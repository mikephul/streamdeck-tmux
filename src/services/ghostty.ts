import streamDeck from "@elgato/streamdeck";
import { execFile, spawn } from "node:child_process";
import { redactArgs, redactLog } from "../security.js";

export async function activate(): Promise<void> {
	await runOk("osascript", ["-e", 'tell application "Ghostty" to activate']);
}

export async function openAttached(session: string): Promise<boolean> {
	const tmuxBin = process.env.HOME ? `${process.env.HOME}/.nix-profile/bin/tmux` : "tmux";
	const ok = await trySpawnDetached("open", [
		"-na",
		"Ghostty",
		"--args",
		"-e",
		tmuxBin,
		"attach",
		"-t",
		session,
	]);
	if (!ok) streamDeck.logger.error("failed to launch Ghostty via open -na");
	return ok;
}

function trySpawnDetached(bin: string, args: string[]): Promise<boolean> {
	return new Promise((resolve) => {
		try {
			const child = spawn(bin, args, {
				detached: true,
				stdio: "ignore",
				cwd: process.env.HOME || "/",
			});
			child.once("error", (err) => {
				streamDeck.logger.warn(`spawn ${bin} failed: ${redactLog(err)}`);
				resolve(false);
			});
			child.once("spawn", () => {
				child.unref();
				resolve(true);
			});
		} catch (err) {
			streamDeck.logger.warn(`spawn ${bin} threw: ${redactLog(err)}`);
			resolve(false);
		}
	});
}

function runOk(bin: string, args: string[]): Promise<void> {
	return new Promise((resolve) => {
		execFile(bin, args, { timeout: 5000 }, (err) => {
			if (err) streamDeck.logger.warn(`${bin} ${redactArgs(args)} failed: ${redactLog(err)}`);
			resolve();
		});
	});
}
