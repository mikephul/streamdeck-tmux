import streamDeck from "@elgato/streamdeck";
import { spawn } from "node:child_process";
import { redactLog } from "../security.js";

export type SpawnResult = { ok: true } | { ok: false; reason: "not-found" | "spawn-failed"; error: unknown };

export function spawnZed(cwd: string): SpawnResult {
	try {
		const child = spawn("zed", [cwd], {
			detached: true,
			stdio: "ignore",
		});
		child.on("error", (err) => {
			const code = (err as NodeJS.ErrnoException).code;
			if (code === "ENOENT") {
				streamDeck.logger.warn("zed not found on PATH");
			} else {
				streamDeck.logger.warn(`zed spawn error: ${redactLog(err)}`);
			}
		});
		child.unref();
		return { ok: true };
	} catch (err) {
		const code = (err as NodeJS.ErrnoException).code;
		if (code === "ENOENT") return { ok: false, reason: "not-found", error: err };
		return { ok: false, reason: "spawn-failed", error: err };
	}
}
