import type { PaneCommandId } from "./types.js";

export type PaneCommandDef = {
	id: PaneCommandId;
	label: string;
	color: string;
	args: string[];
};

const SPLIT_COLOR = "#22c55e";
const NAV_COLOR = "#3b82f6";
const MUTATE_COLOR = "#a855f7";
const DANGER_COLOR = "#ef4444";
const RESIZE_COLOR = "#f59e0b";

export const PANE_COMMANDS: Record<PaneCommandId, PaneCommandDef> = {
	"split-v": { id: "split-v", label: "Split V", color: SPLIT_COLOR, args: ["split-window", "-h", "-c", "#{pane_current_path}"] },
	"split-h": { id: "split-h", label: "Split H", color: SPLIT_COLOR, args: ["split-window", "-v", "-c", "#{pane_current_path}"] },
	"pane-left": { id: "pane-left", label: "Pane ←", color: NAV_COLOR, args: ["select-pane", "-L"] },
	"pane-right": { id: "pane-right", label: "Pane →", color: NAV_COLOR, args: ["select-pane", "-R"] },
	"pane-up": { id: "pane-up", label: "Pane ↑", color: NAV_COLOR, args: ["select-pane", "-U"] },
	"pane-down": { id: "pane-down", label: "Pane ↓", color: NAV_COLOR, args: ["select-pane", "-D"] },
	zoom: { id: "zoom", label: "Zoom", color: MUTATE_COLOR, args: ["resize-pane", "-Z"] },
	kill: { id: "kill", label: "Kill", color: DANGER_COLOR, args: ["kill-pane"] },
	"swap-left": { id: "swap-left", label: "Swap ←", color: MUTATE_COLOR, args: ["swap-pane", "-U"] },
	"swap-right": { id: "swap-right", label: "Swap →", color: MUTATE_COLOR, args: ["swap-pane", "-D"] },
	"resize-left": { id: "resize-left", label: "Size ←", color: RESIZE_COLOR, args: ["resize-pane", "-L", "5"] },
	"resize-right": { id: "resize-right", label: "Size →", color: RESIZE_COLOR, args: ["resize-pane", "-R", "5"] },
	"resize-up": { id: "resize-up", label: "Size ↑", color: RESIZE_COLOR, args: ["resize-pane", "-U", "5"] },
	"resize-down": { id: "resize-down", label: "Size ↓", color: RESIZE_COLOR, args: ["resize-pane", "-D", "5"] },
};

export const DEFAULT_PANE_COMMAND: PaneCommandId = "split-v";

export type { PaneCommandId };
