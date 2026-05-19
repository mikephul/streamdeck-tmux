import type { AgentState, AgentStatus } from "../types.js";

const GRAY = "#475569";
const DIM = "#94a3b8";
const WHITE = "#f8fafc";
const BG = "#0b1220";
const NAME_BOX_W = 124;
const MARQUEE_GAP = 34;
const MARQUEE_SPEED_PX_PER_SEC = 34;
const MARQUEE_HOLD_MS = 900;

const CWD_Y_WITH_BRANCH = 56;
const CWD_Y_NO_BRANCH = 64;
const BRANCH_Y = 86;
const STATE_IDLE_COLOR = "#22c55e";
const STATE_WORKING_COLOR = "#eab308";
const STATE_WAITING_COLOR = "#a855f7";
const STATE_DONE_COLOR = "#3b82f6";
const STATE_ERROR_COLOR = "#ef4444";
const WORKING_DOTS_INTERVAL_MS = 80;
const WORKING_DOTS_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;

export type FilledOpts = {
	cwd: string;
	branch?: string | null;
	active: boolean;
	color: string;
	timeMs?: number;
	agent?: AgentStatus;
};

export function renderFilled(opts: FilledOpts): string {
	const timeMs = opts.timeMs ?? Date.now();
	const agent = opts.agent;
	const cwd = truncate(opts.cwd || "(none)", 24);
	const branch = opts.branch ? truncate(opts.branch, 18) : "";
	const hasBranch = branch.length > 0;
	const cwdY = hasBranch ? CWD_Y_WITH_BRANCH : CWD_Y_NO_BRANCH;
	const barColor = opts.color;

	const cwdFont = nameFontSize(cwd);
	const cwdWidth = proportionalTextWidth(cwd, cwdFont);
	const cwdMarquee = cwdWidth > NAME_BOX_W;
	const cwdSvg = cwdMarquee
		? renderMarqueeName(cwd, cwdFont, cwdWidth, timeMs, cwdY)
		: renderCenteredName(cwd, cwdFont, cwdY);

	const branchSvg = hasBranch
		? `<text x="72" y="${BRANCH_Y}" text-anchor="middle" font-family="Menlo, monospace" font-weight="600" font-size="${branchFontSize(branch)}" fill="${DIM}">${escapeXml(branch)}</text>`
		: "";

	const agentRowSvg = agent ? renderAgentRow(agent, timeMs) : "";
	const barOpacity = opts.active ? 1 : 0.3;

	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${BG}"/>
  <rect x="0" y="0" width="144" height="12" fill="${barColor}" opacity="${barOpacity}"/>
  ${cwdSvg}
  ${branchSvg}
  ${agentRowSvg}
</svg>`;
	return svgDataUrl(svg);
}

function renderAgentRow(status: AgentStatus, timeMs: number): string {
	const agent = status.agent;
	const agentFontSize = 20;
	const agentTextWidth = monoTextWidth(agent, agentFontSize);
	const glyphRadius = 12;
	const gap = 10;
	const groupW = glyphRadius * 2 + gap + agentTextWidth;
	const startX = 72 - groupW / 2;
	const glyphCx = startX + glyphRadius;
	const textX = glyphCx + glyphRadius + gap;
	const cy = 122;
	const glyphSvg = renderStateGlyph(status.state, timeMs, glyphCx, cy, glyphRadius);
	const textSvg = `<text x="${textX.toFixed(1)}" y="${(cy + 7).toFixed(1)}" text-anchor="start" font-family="Menlo, monospace" font-weight="600" font-size="${agentFontSize}" fill="${WHITE}">${escapeXml(agent)}</text>`;
	return `${glyphSvg}${textSvg}`;
}

function renderStateGlyph(state: AgentState, timeMs: number, cx: number, cy: number, r: number): string {
	const t = `translate(${cx} ${cy})`;
	const swNum = r * 0.25;
	const sw = swNum.toFixed(2);
	switch (state) {
		case "idle":
			return `<g transform="${t}"><path d="M${(-r * 0.6).toFixed(2)} 0 L${(-r * 0.15).toFixed(2)} ${(r * 0.55).toFixed(2)} L${(r * 0.7).toFixed(2)} ${(-r * 0.55).toFixed(2)}" stroke="${STATE_IDLE_COLOR}" stroke-width="${sw}" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`;
		case "working": {
			const frameIndex = Math.floor(timeMs / WORKING_DOTS_INTERVAL_MS) % WORKING_DOTS_FRAMES.length;
			const frame = WORKING_DOTS_FRAMES[frameIndex];
			return `<g transform="${t}"><text x="0" y="${(r * 0.72).toFixed(2)}" text-anchor="middle" font-family="Menlo, monospace" font-size="${(r * 1.9).toFixed(2)}" font-weight="700" fill="${STATE_WORKING_COLOR}">${escapeXml(frame)}</text></g>`;
		}
		case "waiting":
			return `<g transform="${t}"><text x="0" y="${(r * 0.55).toFixed(2)}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="${(r * 1.6).toFixed(2)}" font-weight="700" fill="${STATE_WAITING_COLOR}">?</text></g>`;
		case "done":
			return `<g transform="${t}"><circle r="${(r * 0.65).toFixed(2)}" fill="${STATE_DONE_COLOR}"/></g>`;
		case "error":
			return `<g transform="${t}"><path d="M${(-r * 0.7).toFixed(2)} ${(r * 0.55).toFixed(2)} L0 ${(-r * 0.7).toFixed(2)} L${(r * 0.7).toFixed(2)} ${(r * 0.55).toFixed(2)} Z" fill="none" stroke="${STATE_ERROR_COLOR}" stroke-width="${sw}" stroke-linejoin="round"/><line x1="0" y1="${(-r * 0.25).toFixed(2)}" x2="0" y2="${(r * 0.2).toFixed(2)}" stroke="${STATE_ERROR_COLOR}" stroke-width="${sw}" stroke-linecap="round"/><circle cx="0" cy="${(r * 0.4).toFixed(2)}" r="${(swNum / 2).toFixed(2)}" fill="${STATE_ERROR_COLOR}"/></g>`;
	}
}

export function renderEmpty(slot: number, color: string): string {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${BG}"/>
  <rect x="0" y="0" width="144" height="12" fill="${color}"/>
  <text x="72" y="92" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="64" fill="${GRAY}">${escapeXml(String(slot))}</text>
  <text x="72" y="124" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="400" font-size="18" fill="${DIM}">+</text>
</svg>`;
	return svgDataUrl(svg);
}

export function renderKilled(): string {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${BG}"/>
  <g transform="translate(44 44) scale(0.78)" fill="none" stroke="${WHITE}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M44 8 H72 V72 H44"/>
    <path d="M8 40 H56"/>
    <path d="M40 24 L56 40 L40 56"/>
  </g>
</svg>`;
	return svgDataUrl(svg);
}

export function renderMessage(text: string): string {
	const lines = text.split("\n");
	const tspans = lines
		.map((line, i) => `<tspan x="72" dy="${i === 0 ? 0 : 20}">${escapeXml(line)}</tspan>`)
		.join("");
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${BG}"/>
  <text x="72" y="72" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="600" font-size="16" fill="${DIM}">${tspans}</text>
</svg>`;
	return svgDataUrl(svg);
}

function nameFontSize(name: string): number {
	const len = name.length;
	if (len <= 5) return 32;
	if (len <= 8) return 26;
	if (len <= 10) return 22;
	if (len <= 14) return 20;
	return 18;
}

function branchFontSize(branch: string): number {
	const len = branch.length;
	if (len <= 10) return 20;
	if (len <= 14) return 18;
	return 16;
}

function renderCenteredName(name: string, fontSize: number, y: number): string {
	return `<text x="72" y="${y}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${fontSize}" fill="${WHITE}">${escapeXml(name)}</text>`;
}

function renderMarqueeName(name: string, fontSize: number, textWidth: number, timeMs: number, y: number): string {
	const offset = marqueeOffset(timeMs, textWidth);
	const firstX = 10 - offset;
	const secondX = firstX + textWidth + MARQUEE_GAP;
	const escaped = escapeXml(name);
	const clipY = y - fontSize;
	const clipH = fontSize + 8;
	return `<defs><clipPath id="name-clip"><rect x="10" y="${clipY}" width="${NAME_BOX_W}" height="${clipH}"/></clipPath></defs>
  <g clip-path="url(#name-clip)">
    <text x="${firstX.toFixed(1)}" y="${y}" text-anchor="start" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${fontSize}" fill="${WHITE}">${escaped}</text>
    <text x="${secondX.toFixed(1)}" y="${y}" text-anchor="start" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${fontSize}" fill="${WHITE}">${escaped}</text>
  </g>`;
}

function proportionalTextWidth(text: string, fontSize: number): number {
	return text.length * fontSize * 0.55;
}

function monoTextWidth(text: string, fontSize: number): number {
	return text.length * fontSize * 0.62;
}

function marqueeOffset(timeMs: number, textWidth: number): number {
	const travel = textWidth + MARQUEE_GAP;
	const scrollMs = (travel / MARQUEE_SPEED_PX_PER_SEC) * 1000;
	const phase = timeMs % (MARQUEE_HOLD_MS + scrollMs);
	if (phase < MARQUEE_HOLD_MS) return 0;
	return ((phase - MARQUEE_HOLD_MS) / scrollMs) * travel;
}

function truncate(s: string, max: number): string {
	if (s.length <= max) return s;
	return s.slice(0, Math.max(1, max - 1)) + "…";
}

function escapeXml(s: string): string {
	return s.replace(/[<>&"']/g, (c) => {
		switch (c) {
			case "<":
				return "&lt;";
			case ">":
				return "&gt;";
			case "&":
				return "&amp;";
			case '"':
				return "&quot;";
			case "'":
				return "&apos;";
			default:
				return c;
		}
	});
}

export function svgDataUrl(svg: string): string {
	return `data:image/svg+xml;base64,${Buffer.from(svg, "utf-8").toString("base64")}`;
}
