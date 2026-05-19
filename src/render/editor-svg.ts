import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { svgDataUrl } from "./slot-svg.js";

const BG = "#0b1220";
const PRESSED_BG = "#1e293b";
const WHITE = "#f8fafc";
const DIM = "#94a3b8";
const ZED_COLOR = "#FFD23F";

const LOGO_DATA_URI: string | null = (() => {
	try {
		const p = fileURLToPath(new URL("../imgs/actions/editor/icon.png", import.meta.url));
		return `data:image/png;base64,${readFileSync(p).toString("base64")}`;
	} catch {
		return null;
	}
})();

export type EditorRenderOpts = {
	cwd: string | null;
	pressed?: boolean;
};

export function renderEditorButton(opts: EditorRenderOpts): string {
	const bg = opts.pressed ? PRESSED_BG : BG;
	const label = opts.cwd ? truncate(basename(opts.cwd), 14) : "no session";
	const cwdColor = opts.cwd ? WHITE : DIM;
	const glyph = LOGO_DATA_URI
		? `<image href="${LOGO_DATA_URI}" x="24" y="8" width="96" height="96" preserveAspectRatio="xMidYMid meet"/>`
		: `<text x="72" y="74" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="800" font-size="56" fill="${ZED_COLOR}">Z</text>`;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${bg}"/>
  ${glyph}
  <text x="72" y="118" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="600" font-size="16" fill="${cwdColor}">${escapeXml(label)}</text>
  ${opts.pressed ? `<rect width="144" height="144" fill="${WHITE}" opacity="0.06"/>` : ""}
</svg>`;
	return svgDataUrl(svg);
}

export function renderEditorMessage(text: string): string {
	const lines = text.split("\n");
	const tspans = lines
		.map((line, i) => `<tspan x="72" dy="${i === 0 ? 0 : 20}">${escapeXml(line)}</tspan>`)
		.join("");
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${BG}"/>
  <text x="72" y="72" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="18" fill="${DIM}">${tspans}</text>
</svg>`;
	return svgDataUrl(svg);
}

function basename(p: string): string {
	const trimmed = p.replace(/\/+$/, "");
	const i = trimmed.lastIndexOf("/");
	return i >= 0 ? trimmed.slice(i + 1) || "/" : trimmed;
}

function truncate(s: string, n: number): string {
	return s.length <= n ? s : s.slice(0, n - 1) + "…";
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
