import type { Pane, PaneLayout } from "../types.js";
import type { PaneCommandDef, PaneCommandId } from "../pane-commands.js";
import { svgDataUrl } from "./slot-svg.js";

const BG = "#0b1220";
const PRESSED_BG = "#1e293b";
const WHITE = "#f8fafc";
const DIM = "#94a3b8";
const FRAME_DIM = "#334155";
const FRAME_INACTIVE = "#475569";
const DANGER = "#ef4444";

const FRAME_X = 16;
const FRAME_Y = 14;
const FRAME_W = 112;
const FRAME_H = 80;
const LABEL_Y = 122;

export type PaneRenderOpts = {
	cmd: PaneCommandDef;
	layout: PaneLayout | null;
	pressed?: boolean;
	holdPreview?: boolean;
	confirmFlash?: boolean;
};

export function renderPaneButton(opts: PaneRenderOpts): string {
	const { cmd, layout, pressed, holdPreview, confirmFlash } = opts;
	if (!layout) return renderNoSession(cmd);

	const active = layout.panes.find((p) => p.active) ?? null;
	const enabled = computeEnabled(cmd.id, layout, active);
	const targetIndex = active ? targetPaneIndex(cmd.id, layout, active) : null;
	const target = targetIndex != null ? (layout.panes.find((p) => p.index === targetIndex) ?? null) : null;

	const bg = pressed ? PRESSED_BG : BG;
	const dimGroup = enabled ? "" : ` opacity="0.4"`;

	const cells = layout.panes
		.map((p) => paneRect(p, layout, p === active, p === target, cmd.id, enabled, confirmFlash))
		.join("");

	const overlay = active ? overlayFor(cmd.id, layout, active, target, holdPreview, confirmFlash) : "";

	const label = cmd.label;
	const badge = `<circle cx="132" cy="12" r="5" fill="${cmd.color}"/>`;

	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${bg}"/>
  ${badge}
  <g${dimGroup}>
    <rect x="${FRAME_X - 2}" y="${FRAME_Y - 2}" width="${FRAME_W + 4}" height="${FRAME_H + 4}" rx="4" fill="none" stroke="${FRAME_DIM}" stroke-width="1.5"/>
    ${cells}
    ${overlay}
  </g>
  <text x="72" y="${LABEL_Y}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="16" fill="${WHITE}"${dimGroup}>${escapeXml(label)}</text>
  ${pressed ? `<rect width="144" height="144" fill="${WHITE}" opacity="0.06"/>` : ""}
</svg>`;
	return svgDataUrl(svg);
}

function renderNoSession(cmd: PaneCommandDef): string {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${BG}"/>
  <circle cx="132" cy="12" r="5" fill="${cmd.color}" opacity="0.5"/>
  <g opacity="0.35">
    <rect x="${FRAME_X}" y="${FRAME_Y}" width="${FRAME_W}" height="${FRAME_H}" rx="4" fill="none" stroke="${FRAME_DIM}" stroke-width="2" stroke-dasharray="4 4"/>
    <text x="72" y="62" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="32" fill="${FRAME_DIM}">—</text>
  </g>
  <text x="72" y="${LABEL_Y}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="16" fill="${DIM}">${escapeXml(cmd.label)}</text>
</svg>`;
	return svgDataUrl(svg);
}

function paneRect(
	pane: Pane,
	layout: PaneLayout,
	isActive: boolean,
	isTarget: boolean,
	cmdId: PaneCommandId,
	enabled: boolean,
	confirmFlash: boolean | undefined,
): string {
	const box = projectPane(pane, layout);
	const killFlash = isActive && cmdId === "kill" && confirmFlash;
	let fill = "none";
	let stroke = FRAME_INACTIVE;
	let strokeWidth = "1.5";
	if (isActive) {
		fill = killFlash ? DANGER : (enabled ? "#1e3a8a22" : "#33415522");
		stroke = WHITE;
		strokeWidth = "2";
	} else if (isTarget) {
		fill = "#33415544";
		stroke = DIM;
		strokeWidth = "2";
	}
	return `<rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>`;
}

function projectPane(pane: Pane, layout: PaneLayout): { x: number; y: number; w: number; h: number } {
	const sx = FRAME_W / Math.max(1, layout.windowWidth);
	const sy = FRAME_H / Math.max(1, layout.windowHeight);
	const x = FRAME_X + pane.left * sx;
	const y = FRAME_Y + pane.top * sy;
	const w = Math.max(2, (pane.right - pane.left + 1) * sx);
	const h = Math.max(2, (pane.bottom - pane.top + 1) * sy);
	return { x, y, w, h };
}

function overlayFor(
	cmdId: PaneCommandId,
	layout: PaneLayout,
	active: Pane,
	target: Pane | null,
	holdPreview: boolean | undefined,
	confirmFlash: boolean | undefined,
): string {
	const box = projectPane(active, layout);
	const cx = box.x + box.w / 2;
	const cy = box.y + box.h / 2;
	const color = WHITE;
	const stroke = `stroke="${color}" stroke-width="2.2" stroke-linecap="round" fill="none"`;
	switch (cmdId) {
		case "split-v": {
			const midX = cx;
			return `<line x1="${midX}" y1="${box.y + 4}" x2="${midX}" y2="${box.y + box.h - 4}" stroke="${color}" stroke-width="2" stroke-dasharray="4 3"/>`;
		}
		case "split-h": {
			const midY = cy;
			return `<line x1="${box.x + 4}" y1="${midY}" x2="${box.x + box.w - 4}" y2="${midY}" stroke="${color}" stroke-width="2" stroke-dasharray="4 3"/>`;
		}
		case "pane-left":
		case "pane-right":
		case "pane-up":
		case "pane-down":
			return navArrow(cmdId, box, target);
		case "zoom":
			return zoomGlyph(box);
		case "kill":
			return killGlyph(box, holdPreview, confirmFlash);
		case "swap-left":
			return swapBadge(box, "L");
		case "swap-right":
			return swapBadge(box, "R");
		case "resize-left":
		case "resize-right":
		case "resize-up":
		case "resize-down":
			return resizeArrow(cmdId, box);
	}
}

function navArrow(cmdId: PaneCommandId, activeBox: { x: number; y: number; w: number; h: number }, target: Pane | null): string {
	void target;
	const cx = activeBox.x + activeBox.w / 2;
	const cy = activeBox.y + activeBox.h / 2;
	const arrowLen = Math.min(activeBox.w, activeBox.h) * 0.5;
	let dx = 0;
	let dy = 0;
	switch (cmdId) {
		case "pane-left":
			dx = -1;
			break;
		case "pane-right":
			dx = 1;
			break;
		case "pane-up":
			dy = -1;
			break;
		case "pane-down":
			dy = 1;
			break;
		default:
			break;
	}
	const ex = cx + dx * arrowLen;
	const ey = cy + dy * arrowLen;
	const headSize = 5;
	const stroke = `stroke="${WHITE}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
	const headLeft = `M ${ex} ${ey} L ${(ex - dx * headSize - dy * headSize).toFixed(1)} ${(ey - dy * headSize + dx * headSize).toFixed(1)}`;
	const headRight = `M ${ex} ${ey} L ${(ex - dx * headSize + dy * headSize).toFixed(1)} ${(ey - dy * headSize - dx * headSize).toFixed(1)}`;
	return `<line x1="${cx}" y1="${cy}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" ${stroke}/><path d="${headLeft}" ${stroke}/><path d="${headRight}" ${stroke}/>`;
}

function zoomGlyph(box: { x: number; y: number; w: number; h: number }): string {
	const cx = box.x + box.w / 2;
	const cy = box.y + box.h / 2;
	const len = Math.min(box.w, box.h) * 0.35;
	const stroke = `stroke="${WHITE}" stroke-width="2.5" stroke-linecap="round" fill="none"`;
	const arrowAt = (dx: number, dy: number) => {
		const ex = cx + dx * len;
		const ey = cy + dy * len;
		const head = 4;
		const hx1 = ex - dx * head - dy * head;
		const hy1 = ey - dy * head + dx * head;
		const hx2 = ex - dx * head + dy * head;
		const hy2 = ey - dy * head - dx * head;
		return `<line x1="${cx}" y1="${cy}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" ${stroke}/><line x1="${ex.toFixed(1)}" y1="${ey.toFixed(1)}" x2="${hx1.toFixed(1)}" y2="${hy1.toFixed(1)}" ${stroke}/><line x1="${ex.toFixed(1)}" y1="${ey.toFixed(1)}" x2="${hx2.toFixed(1)}" y2="${hy2.toFixed(1)}" ${stroke}/>`;
	};
	const inv = Math.SQRT1_2;
	return arrowAt(-inv, -inv) + arrowAt(inv, -inv) + arrowAt(-inv, inv) + arrowAt(inv, inv);
}

function killGlyph(box: { x: number; y: number; w: number; h: number }, holdPreview: boolean | undefined, confirmFlash: boolean | undefined): string {
	const cx = box.x + box.w / 2;
	const cy = box.y + box.h / 2;
	const r = Math.min(box.w, box.h) * 0.3;
	const color = confirmFlash ? WHITE : DANGER;
	const opacity = holdPreview ? "1" : "0.85";
	return `<g opacity="${opacity}"><line x1="${(cx - r).toFixed(1)}" y1="${(cy - r).toFixed(1)}" x2="${(cx + r).toFixed(1)}" y2="${(cy + r).toFixed(1)}" stroke="${color}" stroke-width="3.5" stroke-linecap="round"/><line x1="${(cx + r).toFixed(1)}" y1="${(cy - r).toFixed(1)}" x2="${(cx - r).toFixed(1)}" y2="${(cy + r).toFixed(1)}" stroke="${color}" stroke-width="3.5" stroke-linecap="round"/></g>`;
}

function swapBadge(box: { x: number; y: number; w: number; h: number }, dir: "L" | "R"): string {
	const cx = box.x + box.w / 2;
	const cy = box.y + box.h / 2;
	const len = Math.min(box.w, box.h) * 0.32;
	const offset = len * 0.4;
	const stroke = `stroke="${WHITE}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
	const sign = dir === "L" ? -1 : 1;
	const topY = cy - offset;
	const botY = cy + offset;
	const ax = cx + sign * len * 0.6;
	const bx = cx - sign * len * 0.6;
	const head = 3.5;
	const arrow = (sx: number, sy: number, ex: number, ey: number) => {
		const dx = ex - sx;
		const dy = ey - sy;
		const m = Math.hypot(dx, dy) || 1;
		const ux = dx / m;
		const uy = dy / m;
		const hx1 = ex - ux * head - uy * head;
		const hy1 = ey - uy * head + ux * head;
		const hx2 = ex - ux * head + uy * head;
		const hy2 = ey - uy * head - ux * head;
		return `<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" ${stroke}/><line x1="${ex.toFixed(1)}" y1="${ey.toFixed(1)}" x2="${hx1.toFixed(1)}" y2="${hy1.toFixed(1)}" ${stroke}/><line x1="${ex.toFixed(1)}" y1="${ey.toFixed(1)}" x2="${hx2.toFixed(1)}" y2="${hy2.toFixed(1)}" ${stroke}/>`;
	};
	return arrow(bx, topY, ax, topY) + arrow(ax, botY, bx, botY);
}

function resizeArrow(cmdId: PaneCommandId, box: { x: number; y: number; w: number; h: number }): string {
	const cx = box.x + box.w / 2;
	const cy = box.y + box.h / 2;
	const stroke = `stroke="${WHITE}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
	const len = Math.min(box.w, box.h) * 0.3;
	const head = 4;
	let dx = 0;
	let dy = 0;
	switch (cmdId) {
		case "resize-left":
			dx = -1;
			break;
		case "resize-right":
			dx = 1;
			break;
		case "resize-up":
			dy = -1;
			break;
		case "resize-down":
			dy = 1;
			break;
	}
	const sx = cx - dx * 4;
	const sy = cy - dy * 4;
	const ex = cx + dx * len;
	const ey = cy + dy * len;
	const hx1 = ex - dx * head - dy * head;
	const hy1 = ey - dy * head + dx * head;
	const hx2 = ex - dx * head + dy * head;
	const hy2 = ey - dy * head - dx * head;
	const wallX1 = dx !== 0 ? ex + dx * 2 : cx - len * 0.7;
	const wallX2 = dx !== 0 ? ex + dx * 2 : cx + len * 0.7;
	const wallY1 = dy !== 0 ? ey + dy * 2 : cy - len * 0.7;
	const wallY2 = dy !== 0 ? ey + dy * 2 : cy + len * 0.7;
	return `<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" ${stroke}/><line x1="${ex.toFixed(1)}" y1="${ey.toFixed(1)}" x2="${hx1.toFixed(1)}" y2="${hy1.toFixed(1)}" ${stroke}/><line x1="${ex.toFixed(1)}" y1="${ey.toFixed(1)}" x2="${hx2.toFixed(1)}" y2="${hy2.toFixed(1)}" ${stroke}/><line x1="${wallX1.toFixed(1)}" y1="${wallY1.toFixed(1)}" x2="${wallX2.toFixed(1)}" y2="${wallY2.toFixed(1)}" stroke="${WHITE}" stroke-width="2" stroke-linecap="round" stroke-dasharray="3 2"/>`;
}

export function computeEnabled(cmdId: PaneCommandId, layout: PaneLayout, active: Pane | null): boolean {
	if (!active) return false;
	const count = layout.panes.length;
	switch (cmdId) {
		case "split-v":
		case "split-h":
			return true;
		case "kill":
			return true;
		case "zoom":
			return count > 1;
		case "swap-left":
		case "swap-right":
			return count > 1;
		case "pane-left":
		case "pane-right":
		case "pane-up":
		case "pane-down":
			return targetPaneIndex(cmdId, layout, active) != null;
		case "resize-left":
		case "resize-right":
		case "resize-up":
		case "resize-down":
			return count > 1 && resizeHasEdge(cmdId, layout, active);
	}
}

function resizeHasEdge(cmdId: PaneCommandId, layout: PaneLayout, active: Pane): boolean {
	switch (cmdId) {
		case "resize-left":
		case "resize-right":
			return active.left > 0 || active.right < layout.windowWidth - 1;
		case "resize-up":
		case "resize-down":
			return active.top > 0 || active.bottom < layout.windowHeight - 1;
		default:
			return true;
	}
}

export function targetPaneIndex(cmdId: PaneCommandId, layout: PaneLayout, active: Pane): number | null {
	const overlapV = (a: Pane, b: Pane) => a.top <= b.bottom && b.top <= a.bottom;
	const overlapH = (a: Pane, b: Pane) => a.left <= b.right && b.left <= a.right;
	let best: Pane | null = null;
	for (const p of layout.panes) {
		if (p.index === active.index) continue;
		switch (cmdId) {
			case "pane-left":
				if (p.right < active.left && overlapV(p, active)) {
					if (!best || p.right > best.right) best = p;
				}
				break;
			case "pane-right":
				if (p.left > active.right && overlapV(p, active)) {
					if (!best || p.left < best.left) best = p;
				}
				break;
			case "pane-up":
				if (p.bottom < active.top && overlapH(p, active)) {
					if (!best || p.bottom > best.bottom) best = p;
				}
				break;
			case "pane-down":
				if (p.top > active.bottom && overlapH(p, active)) {
					if (!best || p.top < best.top) best = p;
				}
				break;
			default:
				return null;
		}
	}
	return best ? best.index : null;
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

export function renderMessage(text: string): string {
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
