import streamDeck from "@elgato/streamdeck";
import { execFileSync } from "node:child_process";
import { userInfo } from "node:os";
import { SlotAction } from "./actions/slot.js";
import { PaneAction } from "./actions/pane.js";
import { SessionAction } from "./actions/session.js";
import { EditorAction } from "./actions/editor.js";

const info = userInfo();
process.env.USER = info.username;
process.env.LOGNAME = info.username;
process.env.HOME = info.homedir || process.env.HOME || `/Users/${info.username}`;
process.env.PWD = process.env.HOME;
delete process.env.OLDPWD;

const extraPath = [
	`${process.env.HOME}/.nix-profile/bin`,
	"/opt/homebrew/bin",
	"/usr/local/bin",
	"/usr/bin",
	"/bin",
];
process.env.PATH = [...extraPath, process.env.PATH ?? ""].join(":");

try {
	const out = execFileSync(
		"/usr/bin/dscl",
		[".", "-read", `/Users/${info.username}`, "UserShell"],
		{ encoding: "utf8", timeout: 2000 },
	);
	const m = out.match(/UserShell:\s*(\S+)/);
	if (m?.[1]) process.env.SHELL = m[1];
} catch {
	process.env.SHELL = process.env.SHELL || "/bin/zsh";
}

streamDeck.actions.registerAction(new SlotAction());
streamDeck.actions.registerAction(new PaneAction());
streamDeck.actions.registerAction(new SessionAction());
streamDeck.actions.registerAction(new EditorAction());
streamDeck.connect();
