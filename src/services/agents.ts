import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentName, AgentState, AgentStatus } from "../types.js";

const STATE_DIR = path.join(os.homedir(), ".streamdeck-tmux", "agents", "state");
const LEGACY_CLAUDE_STATE_DIR = path.join(os.homedir(), ".claude", "streamdeck", "state");
const CACHE_TTL_MS = 200;
const STATUS_STALE_MS = 5 * 60 * 1000;
const PROCESS_CACHE_TTL_MS = 500;

type AgentContext = {
	session: string;
	windowIndex: number;
	active: boolean;
	command: string;
	paneId: string;
	panePid: number | null;
};

type CacheEntry = {
	expiresAt: number;
	mtimeMs: number;
	status: AgentStatus | null;
};

type AttentionEntry = {
	agent: AgentName;
	paneId: string;
	rawState: AgentState;
	done: boolean;
};

type ProcessInfo = {
	pid: number;
	ppid: number;
	command: string;
};

const cache = new Map<string, CacheEntry>();
const attention = new Map<string, AttentionEntry>();
let processCache: { expiresAt: number; processes: ProcessInfo[] } | null = null;

export async function loadAgentStatus(ctx: AgentContext): Promise<AgentStatus | null> {
	const agent = await liveAgentForContext(ctx);
	if (!agent) {
		clearWindowAttention(ctx.session, ctx.windowIndex);
		return null;
	}

	const status = await loadFreshHookStatus(ctx, agent);
	const rawStatus = status ?? {
		agent,
		state: "idle" as const,
		statusLine: "",
		updatedAt: 0,
	};

	return withDerivedDoneState(ctx, rawStatus);
}

async function liveAgentForContext(ctx: AgentContext): Promise<AgentName | null> {
	return agentFromCommandText(ctx.command) ??
		(isShellCommand(ctx.command) ? null : detectAgentInPaneProcessTree(ctx.panePid));
}

function agentFromCommandText(command: string): AgentName | null {
	const text = command.trim();
	const lower = text.toLowerCase();
	if (/(^|[\s/])claude-code($|[\s/])/.test(lower)) return "claude";
	if (/(^|[\s/])claude($|[\s/])/.test(lower)) return "claude";
	if (/(^|[\s/])codex($|[\s/])/.test(lower)) return "codex";
	if (/(^|[\s/])cursor-agent($|[\s/])/.test(lower)) return "cursor";
	if (/(^|[\s/])agent($|[\s/])/.test(lower)) return "cursor";
	if (/(^|[\s/])pi($|[\s/])/.test(lower)) return "pi";
	if (/(^|[\s/])droid($|[\s/])/.test(lower)) return "droid";

	const first = text.split(/\s+/, 1)[0] ?? "";
	const name = path.basename(first).toLowerCase();
	switch (name) {
		case "claude":
		case "claude-code":
			return "claude";
		case "codex":
			return "codex";
		case "agent":
		case "cursor-agent":
			return "cursor";
		case "pi":
			return "pi";
		case "droid":
			return "droid";
		default:
			return null;
	}
}

function isShellCommand(command: string): boolean {
	const name = path.basename(command.trim()).toLowerCase();
	return name === "sh" || name === "bash" || name === "zsh" || name === "fish" || name === "nu";
}

async function detectAgentInPaneProcessTree(panePid: number | null): Promise<AgentName | null> {
	if (panePid == null) return null;
	const processes = await listProcesses();
	const childrenByParent = new Map<number, ProcessInfo[]>();
	for (const process of processes) {
		const siblings = childrenByParent.get(process.ppid);
		if (siblings) siblings.push(process);
		else childrenByParent.set(process.ppid, [process]);
	}

	const seen = new Set<number>();
	const queue = [panePid];
	while (queue.length > 0) {
		const pid = queue.shift();
		if (pid == null || seen.has(pid)) continue;
		seen.add(pid);
		const children = childrenByParent.get(pid) ?? [];
		for (const child of children) {
			const agent = agentFromCommandText(child.command);
			if (agent) return agent;
			queue.push(child.pid);
		}
	}
	return null;
}

function listProcesses(): Promise<ProcessInfo[]> {
	const now = Date.now();
	if (processCache && processCache.expiresAt > now) {
		return Promise.resolve(processCache.processes);
	}

	return new Promise((resolve) => {
		execFile("ps", ["-axo", "pid=,ppid=,command="], { timeout: 1000 }, (err, stdout) => {
			if (err) {
				resolve([]);
				return;
			}
			const processes: ProcessInfo[] = [];
			for (const line of String(stdout ?? "").split("\n")) {
				const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
				if (!match) continue;
				const pid = Number(match[1]);
				const ppid = Number(match[2]);
				if (!Number.isFinite(pid) || !Number.isFinite(ppid)) continue;
				processes.push({ pid, ppid, command: match[3] ?? "" });
			}
			processCache = { expiresAt: Date.now() + PROCESS_CACHE_TTL_MS, processes };
			resolve(processes);
		});
	});
}

async function loadFreshHookStatus(
	ctx: AgentContext,
	agent: AgentName,
): Promise<AgentStatus | null> {
	const primary = await loadStatusFile(stateFile(ctx), agent, STATUS_STALE_MS);
	if (primary) return primary;

	if (agent !== "claude") return null;
	return loadStatusFile(legacyClaudeStateFile(ctx), "claude", STATUS_STALE_MS);
}

async function loadStatusFile(
	file: string,
	expectedAgent: AgentName,
	staleMs: number,
): Promise<AgentStatus | null> {
	const now = Date.now();
	const cached = cache.get(file);
	if (cached && cached.expiresAt > now) return cached.status;

	let mtimeMs = 0;
	try {
		const st = await fs.stat(file);
		mtimeMs = st.mtimeMs;
		if (now - mtimeMs > staleMs) {
			cache.set(file, { expiresAt: now + CACHE_TTL_MS, mtimeMs, status: null });
			return null;
		}
	} catch {
		cache.set(file, { expiresAt: now + CACHE_TTL_MS, mtimeMs: 0, status: null });
		return null;
	}

	if (cached && cached.mtimeMs === mtimeMs) {
		cached.expiresAt = now + CACHE_TTL_MS;
		return cached.status;
	}

	let status: AgentStatus | null = null;
	try {
		const raw = await fs.readFile(file, "utf8");
		const parsed = JSON.parse(raw) as Partial<AgentStatus>;
		const parsedAgent = isAgentName(parsed.agent) ? parsed.agent : expectedAgent;
		const updatedAt = typeof parsed.updatedAt === "number" ? parsed.updatedAt : mtimeMs;
		if (parsedAgent === expectedAgent && parsed.state && isAgentState(parsed.state)) {
			status = {
				agent: parsedAgent,
				state: parsed.state,
				statusLine: typeof parsed.statusLine === "string" ? parsed.statusLine : "",
				tool: typeof parsed.tool === "string" ? parsed.tool : undefined,
				model: typeof parsed.model === "string" ? parsed.model : undefined,
				updatedAt,
			};
		}
	} catch {
		status = null;
	}

	cache.set(file, { expiresAt: now + CACHE_TTL_MS, mtimeMs, status });
	return status;
}

function withDerivedDoneState(ctx: AgentContext, status: AgentStatus): AgentStatus {
	const key = attentionKey(ctx.session, ctx.windowIndex);
	const previous = attention.get(key);
	const rawState = status.state === "done" ? "idle" : status.state;
	let state: AgentState = rawState;

	if (rawState === "idle" && !ctx.active) {
		if (
			previous?.agent === status.agent &&
			previous.paneId === ctx.paneId &&
			(previous.done || isAttentionState(previous.rawState))
		) {
			state = "done";
		}
	}

	attention.set(key, {
		agent: status.agent,
		paneId: ctx.paneId,
		rawState,
		done: state === "done",
	});

	if (ctx.active && state === "done") state = "idle";
	return { ...status, state };
}

function isAttentionState(state: AgentState): boolean {
	return state === "working" || state === "waiting" || state === "error";
}

function clearWindowAttention(session: string, windowIndex: number): void {
	attention.delete(attentionKey(session, windowIndex));
}

function stateFile(ctx: AgentContext): string {
	return path.join(
		STATE_DIR,
		`${sanitize(ctx.session)}_${ctx.windowIndex}_${sanitize(ctx.paneId)}.json`,
	);
}

function legacyClaudeStateFile(ctx: AgentContext): string {
	return path.join(
		LEGACY_CLAUDE_STATE_DIR,
		`${sanitize(ctx.session)}_${ctx.windowIndex}.json`,
	);
}

function attentionKey(session: string, windowIndex: number): string {
	return `${session}:${windowIndex}`;
}

function isAgentName(v: unknown): v is AgentName {
	return v === "claude" || v === "codex" || v === "cursor" || v === "pi" || v === "droid";
}

function isAgentState(v: string): v is AgentState {
	return (
		v === "working" ||
		v === "waiting" ||
		v === "idle" ||
		v === "done" ||
		v === "error"
	);
}

function sanitize(s: string): string {
	return s.replace(/[^A-Za-z0-9_.-]/g, "_");
}
