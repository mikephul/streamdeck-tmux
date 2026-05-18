const GREEN = "#22c55e";
const GRAY = "#475569";
const DIM = "#94a3b8";
const WHITE = "#f8fafc";
const BG = "#0b1220";
const DETAIL_BOX_X = 10;
const DETAIL_BOX_W = 124;
const DETAIL_Y = 101;
const MARQUEE_GAP = 34;
const MARQUEE_SPEED_PX_PER_SEC = 34;
const MARQUEE_HOLD_MS = 900;

export type FilledOpts = {
	name: string;
	command: string;
	branch?: string | null;
	active: boolean;
	color: string;
	timeMs?: number;
};

export function renderFilled(opts: FilledOpts): string {
	const name = truncate(opts.name || "(unnamed)", 12);
	const detail = opts.branch || opts.command || "";
	const dot = opts.active ? GREEN : GRAY;
	const nameFont = nameFontSize(name);
	const detailFont = detailFontSize(detail);
	const detailWidth = monoTextWidth(detail, detailFont);
	const marquee = detailWidth > DETAIL_BOX_W;
	const detailSvg = marquee
		? renderMarqueeDetail(detail, detailFont, detailWidth, opts.timeMs ?? Date.now())
		: renderCenteredDetail(detail, detailFont);
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144">
  <rect width="144" height="144" fill="${BG}"/>
  <rect x="0" y="0" width="144" height="12" fill="${opts.color}"/>
  <text x="72" y="64" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${nameFont}" fill="${WHITE}">${escapeXml(name)}</text>
  ${detailSvg}
  <circle cx="126" cy="126" r="8" fill="${dot}"/>
</svg>`;
	return svgDataUrl(svg);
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
	if (len <= 8) return 24;
	if (len <= 10) return 20;
	return 18;
}

function detailFontSize(detail: string): number {
	const len = detail.length;
	if (len <= 10) return 24;
	if (len <= 14) return 22;
	return 20;
}

function renderCenteredDetail(detail: string, fontSize: number): string {
	return `<text x="72" y="${DETAIL_Y}" text-anchor="middle" font-family="Menlo, monospace" font-weight="700" font-size="${fontSize}" fill="${DIM}">${escapeXml(detail)}</text>`;
}

function renderMarqueeDetail(detail: string, fontSize: number, textWidth: number, timeMs: number): string {
	const offset = marqueeOffset(timeMs, textWidth);
	const firstX = DETAIL_BOX_X - offset;
	const secondX = firstX + textWidth + MARQUEE_GAP;
	const escaped = escapeXml(detail);
	return `<defs><clipPath id="detail-clip"><rect x="${DETAIL_BOX_X}" y="78" width="${DETAIL_BOX_W}" height="34"/></clipPath></defs>
  <g clip-path="url(#detail-clip)">
    <text x="${firstX.toFixed(1)}" y="${DETAIL_Y}" text-anchor="start" font-family="Menlo, monospace" font-weight="700" font-size="${fontSize}" fill="${DIM}">${escaped}</text>
    <text x="${secondX.toFixed(1)}" y="${DETAIL_Y}" text-anchor="start" font-family="Menlo, monospace" font-weight="700" font-size="${fontSize}" fill="${DIM}">${escaped}</text>
  </g>`;
}

function marqueeOffset(timeMs: number, textWidth: number): number {
	const travel = textWidth + MARQUEE_GAP;
	const scrollMs = (travel / MARQUEE_SPEED_PX_PER_SEC) * 1000;
	const phase = timeMs % (MARQUEE_HOLD_MS + scrollMs);
	if (phase < MARQUEE_HOLD_MS) return 0;
	return ((phase - MARQUEE_HOLD_MS) / scrollMs) * travel;
}

function monoTextWidth(text: string, fontSize: number): number {
	return text.length * fontSize * 0.62;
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
