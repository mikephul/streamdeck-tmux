export const SLOT_COLORS = [
	"#ef4444",
	"#f97316",
	"#eab308",
	"#22c55e",
	"#06b6d4",
	"#3b82f6",
	"#a855f7",
	"#ec4899",
] as const;

export function slotColor(index: number): string {
	const n = SLOT_COLORS.length;
	const i = ((index % n) + n) % n;
	return SLOT_COLORS[i];
}
