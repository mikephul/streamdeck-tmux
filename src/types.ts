export type Window = {
	index: number;
	name: string;
	active: boolean;
	command: string;
	path: string;
};

export type SlotSettings = {
	slot?: number;
};

export type GlobalSettings = {
	session?: string;
	pollMs?: number;
};
