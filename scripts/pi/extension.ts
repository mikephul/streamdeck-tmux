// Stream Deck tmux plugin -> pi-coding-agent integration.
//
// Writes pi agent state JSON to ~/.streamdeck-tmux/agents/state/ so the
// Stream Deck slot button can show working / waiting / idle / done / error
// for the active pi process in each tmux pane.
//
// Drop this file at ~/.pi/agent/extensions/streamdeck-tmux.ts (the installer
// in scripts/pi/install.sh does this for you).

import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type State = "working" | "waiting" | "idle" | "error";

type PaneKey = {
	session: string;
	window: string;
	paneId: string;
};

const STATE_DIR =
	process.env.STREAMDECK_TMUX_STATE_DIR ??
	path.join(os.homedir(), ".streamdeck-tmux", "agents", "state");

export default function (pi: ExtensionAPI) {
	const key = resolvePaneKey();
	if (!key) return; // not running inside tmux — nothing to do

	mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
	try {
		chmodSync(STATE_DIR, 0o700);
	} catch {
		// best-effort; ignore filesystem errors
	}
	const stateFile = path.join(
		STATE_DIR,
		`${sanitize(key.session)}_${key.window}_${sanitize(key.paneId)}.json`,
	);

	const write = (state: State, tool?: string, model?: string) => {
		const payload = {
			agent: "pi",
			state,
			statusLine: "",
			tool: tool ?? "",
			model: model ?? "",
			session: key.session,
			window: key.window,
			paneId: key.paneId,
			updatedAt: Date.now(),
		};
		try {
			const tmp = `${stateFile}.tmp.${process.pid}`;
			writeFileSync(tmp, `${JSON.stringify(payload)}\n`, { mode: 0o600 });
			renameSync(tmp, stateFile);
		} catch {
			// best-effort; ignore filesystem errors
		}
	};

	const release = () => {
		try {
			rmSync(stateFile, { force: true });
		} catch {
			// ignore
		}
	};

	// Initial idle state so the badge appears as soon as pi starts.
	write("idle");

	pi.on("session_start", () => {
		write("idle");
	});

	pi.on("before_agent_start", () => {
		write("working");
	});

	pi.on("agent_start", () => {
		write("working");
	});

	pi.on("tool_call", async (event: { toolName?: string; input?: { command?: string } }, ctx: any) => {
		write("working", event?.toolName);

		// Demo permission gate: confirm dangerous bash commands. While the
		// confirm dialog is open, the pane is genuinely waiting on the user,
		// so we surface `waiting` to the Stream Deck.
		if (
			event?.toolName === "bash" &&
			typeof event?.input?.command === "string" &&
			isDangerous(event.input.command)
		) {
			write("waiting", event.toolName);
			try {
				const ok = await ctx?.ui?.confirm?.(
					"Dangerous command",
					`Allow: ${event.input.command}`,
				);
				write("working", event.toolName);
				if (ok === false) return { block: true, reason: "Blocked by user" };
			} catch {
				write("working", event.toolName);
			}
		}
	});

	pi.on("agent_end", () => {
		write("idle");
	});

	pi.on("session_shutdown", () => {
		release();
	});

	process.on("exit", release);
	process.on("SIGINT", () => {
		release();
		process.exit(130);
	});
	process.on("SIGTERM", () => {
		release();
		process.exit(143);
	});
}

function isDangerous(cmd: string): boolean {
	const c = cmd.trim();
	return /\brm\s+-[a-z]*r[a-z]*f?\b/i.test(c) ||
		/\bsudo\b/.test(c) ||
		/STREAMDECK_WAITING_DEMO/.test(c);
}

function resolvePaneKey(): PaneKey | null {
	if (!process.env.TMUX) return null;
	const pane = process.env.TMUX_PANE;
	const args = pane
		? ["display-message", "-p", "-t", pane, "#{session_name}|#{window_index}|#{pane_id}"]
		: ["display-message", "-p", "#{session_name}|#{window_index}|#{pane_id}"];
	let out: string;
	try {
		out = execFileSync("tmux", args, { encoding: "utf8", timeout: 1000 }).trim();
	} catch {
		return null;
	}
	const [session, window, paneId] = out.split("|");
	if (!session || !window || !paneId) return null;
	return { session, window, paneId };
}

function sanitize(s: string): string {
	return s.replace(/[^A-Za-z0-9_.-]/g, "_");
}
