import type { SessionCommandDef, SessionCommandId } from "../session-commands.js";
import { SESSION_COMMANDS } from "../session-commands.js";
import type { SessionState } from "../types.js";
import { svgDataUrl } from "./slot-svg.js";

const BG = "#0b1220";
const WHITE = "#f8fafc";
const DIM = "#94a3b8";
const FRAME_DIM = "#334155";
const DANGER = "#ef4444";

const GLYPH_CX = 72;
const GLYPH_CY = 56;
const GLYPH_R = 22;

export type SessionRenderOpts = {
	cmd: SessionCommandDef;
	target: string;
	state: SessionState | null;
	pressed?: boolean;
	holdPreview?: boolean;
	confirmFlash?: boolean;
};

export type AttachVariant = "absent" | "detached" | "attached";

export function pickAttachVariant(target: string, state: SessionState | null): AttachVariant {
	if (!target || !state) return "absent";
	if (!state.sessions.includes(target)) return "absent";
	const count = state.clientsBySession.get(target) ?? 0;
	return count > 0 ? "attached" : "detached";
}

export function renderSessionButton(opts: SessionRenderOpts): string {
	const { cmd, target, state, pressed, holdPreview, confirmFlash } = opts;
	const sessions = state?.sessions ?? null;

	let displayCmd = cmd;
	let attachCount = 0;
	let attachVariant: AttachVariant | null = null;
	if (cmd.id === "attach") {
		attachVariant = pickAttachVariant(target, state);
		attachCount = state?.clientsBySession.get(target) ?? 0;
		if (attachVariant === "attached") {
			displayCmd = SESSION_COMMANDS.detach;
		}
	}

	const enabled = cmd.id === "attach"
		? true
		: computeSessionEnabled(cmd, target, sessions);
	const dim = cmd.id === "attach" && attachVariant === "absent";
	const dimGroup = enabled && !dim ? "" : ` opacity="0.4"`;
	const badge = `<circle cx="132" cy="12" r="5" fill="${displayCmd.color}"/>`;
	const glyph = glyphFor(displayCmd.id, holdPreview, confirmFlash);
	const subtitle = target ? target : "—";
	const subtitleColor = target ? DIM : FRAME_DIM;
	const label = displayCmd.label;
	const countBadge =
		cmd.id === "attach" && attachCount >= 2
			? `<circle cx="116" cy="12" r="8" fill="${displayCmd.color}"/><text x="116" y="16" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="11" fill="${WHITE}">${attachCount}</text>`
			: "";

	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${BG}"/>
  ${badge}
  ${countBadge}
  <g${dimGroup}>${glyph}</g>
  <text x="72" y="104" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="16" fill="${WHITE}"${dimGroup}>${escapeXml(label)}</text>
  <text x="72" y="126" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="600" font-size="12" fill="${subtitleColor}"${dimGroup}>${escapeXml(truncate(subtitle, 14))}</text>
  ${pressed ? `<rect width="144" height="144" fill="${WHITE}" opacity="0.06"/>` : ""}
</svg>`;
	return svgDataUrl(svg);
}

export function computeSessionEnabled(
	cmd: SessionCommandDef,
	target: string,
	sessions: string[] | null,
): boolean {
	if (cmd.id === "attach") return true;
	if (cmd.id === "kill-server" || cmd.id === "detach") return true;
	if (cmd.needsTarget && !target) return false;
	if (sessions === null) return true;
	if (cmd.requiresExisting) return sessions.includes(target);
	if (cmd.requiresAbsent) return !sessions.includes(target);
	return true;
}

function glyphFor(id: SessionCommandId, holdPreview: boolean | undefined, confirmFlash: boolean | undefined): string {
	switch (id) {
		case "switch":
			return switchGlyph();
		case "attach":
			return attachGlyph();
		case "new":
			return plusGlyph();
		case "kill":
			return xGlyph(DANGER, holdPreview, confirmFlash);
		case "kill-server":
			return killServerGlyph(holdPreview, confirmFlash);
		case "detach":
			return detachGlyph();
		case "rename":
			return renameGlyph();
	}
}

function switchGlyph(): string {
	const cx = GLYPH_CX;
	const cy = GLYPH_CY;
	const r = GLYPH_R;
	const stroke = `stroke="${WHITE}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
	const box = `<rect x="${cx - 4}" y="${cy - r}" width="${r + 4}" height="${r * 2}" rx="3" ${stroke}/>`;
	const shaftY = cy;
	const shaftX1 = cx - r;
	const shaftX2 = cx - 8;
	const headSize = 6;
	const arrow = `<line x1="${shaftX1}" y1="${shaftY}" x2="${shaftX2}" y2="${shaftY}" ${stroke}/><path d="M ${shaftX2} ${shaftY} L ${shaftX2 - headSize} ${shaftY - headSize}" ${stroke}/><path d="M ${shaftX2} ${shaftY} L ${shaftX2 - headSize} ${shaftY + headSize}" ${stroke}/>`;
	return box + arrow;
}

function attachGlyph(): string {
	const cx = GLYPH_CX;
	const cy = GLYPH_CY;
	const r = GLYPH_R;
	const stroke = `stroke="${WHITE}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
	const termX = cx - 4;
	const termW = r + 6;
	const termY = cy - r;
	const termH = r * 2;
	const term = `<rect x="${termX}" y="${termY}" width="${termW}" height="${termH}" rx="3" ${stroke}/>`;
	const prompt = `<text x="${termX + 5}" y="${cy + 4}" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="10" fill="${WHITE}">&gt;_</text>`;
	const shaftX1 = cx - r;
	const shaftX2 = cx - 8;
	const headSize = 6;
	const arrow = `<line x1="${shaftX1}" y1="${cy}" x2="${shaftX2}" y2="${cy}" ${stroke}/><path d="M ${shaftX2} ${cy} L ${shaftX2 - headSize} ${cy - headSize}" ${stroke}/><path d="M ${shaftX2} ${cy} L ${shaftX2 - headSize} ${cy + headSize}" ${stroke}/>`;
	return term + prompt + arrow;
}

function plusGlyph(): string {
	const cx = GLYPH_CX;
	const cy = GLYPH_CY;
	const r = GLYPH_R - 2;
	const stroke = `stroke="${WHITE}" stroke-width="4" stroke-linecap="round"`;
	return `<line x1="${cx - r}" y1="${cy}" x2="${cx + r}" y2="${cy}" ${stroke}/><line x1="${cx}" y1="${cy - r}" x2="${cx}" y2="${cy + r}" ${stroke}/>`;
}

function xGlyph(color: string, holdPreview: boolean | undefined, confirmFlash: boolean | undefined): string {
	const cx = GLYPH_CX;
	const cy = GLYPH_CY;
	const r = GLYPH_R - 4;
	const c = confirmFlash ? WHITE : color;
	const opacity = holdPreview ? "1" : "0.9";
	return `<g opacity="${opacity}"><line x1="${cx - r}" y1="${cy - r}" x2="${cx + r}" y2="${cy + r}" stroke="${c}" stroke-width="4" stroke-linecap="round"/><line x1="${cx + r}" y1="${cy - r}" x2="${cx - r}" y2="${cy + r}" stroke="${c}" stroke-width="4" stroke-linecap="round"/></g>`;
}

function killServerGlyph(holdPreview: boolean | undefined, confirmFlash: boolean | undefined): string {
	const cx = GLYPH_CX;
	const cy = GLYPH_CY;
	const c = confirmFlash ? WHITE : DANGER;
	const stroke = `stroke="${c}" stroke-width="2" fill="none"`;
	const stackY = cy - 12;
	const w = 30;
	const h = 8;
	const x = cx - w / 2;
	const stack = `<rect x="${x}" y="${stackY}" width="${w}" height="${h}" rx="1.5" ${stroke}/><rect x="${x}" y="${stackY + h + 2}" width="${w}" height="${h}" rx="1.5" ${stroke}/><circle cx="${x + 4}" cy="${stackY + h / 2}" r="1.2" fill="${c}"/><circle cx="${x + 4}" cy="${stackY + h + 2 + h / 2}" r="1.2" fill="${c}"/>`;
	const r = 8;
	const xc = cx;
	const yc = cy + 18;
	const opacity = holdPreview ? "1" : "0.9";
	const xglyph = `<g opacity="${opacity}"><line x1="${xc - r}" y1="${yc - r}" x2="${xc + r}" y2="${yc + r}" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/><line x1="${xc + r}" y1="${yc - r}" x2="${xc - r}" y2="${yc + r}" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/></g>`;
	return stack + xglyph;
}

function detachGlyph(): string {
	const cx = GLYPH_CX;
	const cy = GLYPH_CY;
	const r = GLYPH_R;
	const stroke = `stroke="${WHITE}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
	const box = `<rect x="${cx - r}" y="${cy - r}" width="${r + 4}" height="${r * 2}" rx="3" ${stroke}/>`;
	const shaftY = cy;
	const shaftX1 = cx;
	const shaftX2 = cx + r;
	const headSize = 6;
	const arrow = `<line x1="${shaftX1}" y1="${shaftY}" x2="${shaftX2}" y2="${shaftY}" ${stroke}/><path d="M ${shaftX2} ${shaftY} L ${shaftX2 - headSize} ${shaftY - headSize}" ${stroke}/><path d="M ${shaftX2} ${shaftY} L ${shaftX2 - headSize} ${shaftY + headSize}" ${stroke}/>`;
	return box + arrow;
}

function renameGlyph(): string {
	const cx = GLYPH_CX;
	const cy = GLYPH_CY;
	const stroke = `stroke="${WHITE}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
	const x1 = cx - 16;
	const y1 = cy + 14;
	const x2 = cx + 14;
	const y2 = cy - 16;
	const shaft = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${stroke}/>`;
	const tip = `<path d="M ${x1} ${y1} L ${x1 - 4} ${y1 + 4} L ${x1 + 2} ${y1 - 2} Z" fill="${WHITE}"/>`;
	const head = `<rect x="${x2 - 5}" y="${y2 - 5}" width="10" height="10" transform="rotate(45 ${x2} ${y2})" fill="${WHITE}"/>`;
	return shaft + tip + head;
}

function truncate(s: string, max: number): string {
	if (s.length <= max) return s;
	return s.slice(0, max - 1) + "…";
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

export function renderSessionMessage(text: string): string {
	const lines = text.split("\n");
	const tspans = lines
		.map((line, i) => `<tspan x="72" dy="${i === 0 ? 0 : 20}">${escapeXml(line)}</tspan>`)
		.join("");
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${BG}"/>
  <text x="72" y="72" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="600" font-size="18" fill="${DIM}">${tspans}</text>
</svg>`;
	return svgDataUrl(svg);
}
