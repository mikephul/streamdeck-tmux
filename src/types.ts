export type AgentName = "claude" | "codex" | "cursor" | "pi" | "droid";

export type AgentState = "working" | "waiting" | "idle" | "done" | "error";

export type AgentStatus = {
	agent: AgentName;
	state: AgentState;
	statusLine: string;
	tool?: string;
	model?: string;
	updatedAt: number;
};

export type Window = {
	index: number;
	name: string;
	active: boolean;
	command: string;
	path: string;
	paneId: string;
	panePid: number | null;
	branch?: string | null;
	agent?: AgentStatus;
};

export type SlotSettings = {
	slot?: number;
};

export type PaneCommandId =
	| "split-v"
	| "split-h"
	| "pane-left"
	| "pane-right"
	| "pane-up"
	| "pane-down"
	| "zoom"
	| "kill"
	| "swap-left"
	| "swap-right"
	| "resize-left"
	| "resize-right"
	| "resize-up"
	| "resize-down";

export type PaneSettings = {
	command?: PaneCommandId;
};

export type Pane = {
	index: number;
	active: boolean;
	left: number;
	top: number;
	right: number;
	bottom: number;
};

export type PaneLayout = {
	panes: Pane[];
	windowWidth: number;
	windowHeight: number;
};

export type SessionCommandId =
	| "switch"
	| "attach"
	| "new"
	| "kill"
	| "kill-server"
	| "detach"
	| "rename";

export type SessionSettings = {
	command?: SessionCommandId;
	target?: string;
	newName?: string;
};

export type EditorSettings = Record<string, never>;

export type SessionState = {
	sessions: string[];
	clientsBySession: Map<string, number>;
};

export type GlobalSettings = {
	session?: string;
	pollMs?: number;
};
