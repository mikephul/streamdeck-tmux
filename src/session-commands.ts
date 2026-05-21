import type { SessionCommandId } from "./types.js";

export type SessionCommandDef = {
	id: SessionCommandId;
	label: string;
	color: string;
	needsTarget: boolean;
	requiresExisting: boolean;
	requiresAbsent: boolean;
	longPress: boolean;
	buildArgs: (target: string, extra?: string) => string[];
};

const SWITCH_COLOR = "#3b82f6";
const ATTACH_COLOR = "#06b6d4";
const CREATE_COLOR = "#22c55e";
const MUTATE_COLOR = "#a855f7";
const DANGER_COLOR = "#ef4444";

export const SESSION_COMMANDS: Record<SessionCommandId, SessionCommandDef> = {
	switch: {
		id: "switch",
		label: "Switch",
		color: SWITCH_COLOR,
		needsTarget: true,
		requiresExisting: true,
		requiresAbsent: false,
		longPress: false,
		buildArgs: (t) => ["switch-client", "-t", t],
	},
	attach: {
		id: "attach",
		label: "Attach",
		color: ATTACH_COLOR,
		needsTarget: true,
		requiresExisting: false,
		requiresAbsent: false,
		longPress: false,
		buildArgs: () => [],
	},
	new: {
		id: "new",
		label: "New",
		color: CREATE_COLOR,
		needsTarget: true,
		requiresExisting: false,
		requiresAbsent: true,
		longPress: false,
		buildArgs: (t) => ["new-session", "-d", "-s", t, "-c", process.env.HOME || "/"],
	},
	kill: {
		id: "kill",
		label: "Kill",
		color: DANGER_COLOR,
		needsTarget: true,
		requiresExisting: true,
		requiresAbsent: false,
		longPress: false,
		buildArgs: (t) => ["kill-session", "-t", t],
	},
	"kill-server": {
		id: "kill-server",
		label: "Kill Srv",
		color: DANGER_COLOR,
		needsTarget: false,
		requiresExisting: false,
		requiresAbsent: false,
		longPress: true,
		buildArgs: () => ["kill-server"],
	},
	detach: {
		id: "detach",
		label: "Detach",
		color: MUTATE_COLOR,
		needsTarget: false,
		requiresExisting: false,
		requiresAbsent: false,
		longPress: false,
		buildArgs: (t) => (t ? ["detach-client", "-s", t] : ["detach-client"]),
	},
	rename: {
		id: "rename",
		label: "Rename",
		color: MUTATE_COLOR,
		needsTarget: true,
		requiresExisting: true,
		requiresAbsent: false,
		longPress: false,
		buildArgs: (t, x) => ["rename-session", "-t", t, x ?? ""],
	},
};

export const DEFAULT_SESSION_COMMAND: SessionCommandId = "switch";

export type { SessionCommandId };
