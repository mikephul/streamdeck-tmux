import { execFile } from "node:child_process";

const CACHE_TTL_MS = 3000;

const cache = new Map<string, { branch: string | null; expiresAt: number }>();
const inFlight = new Map<string, Promise<string | null>>();

export async function resolveGitBranch(cwd: string): Promise<string | null> {
	const dir = cwd.trim();
	if (!dir) return null;

	const now = Date.now();
	const cached = cache.get(dir);
	if (cached && cached.expiresAt > now) return cached.branch;

	const pending = inFlight.get(dir);
	if (pending) return pending;

	const lookup = lookupGitBranch(dir)
		.then((branch) => {
			cache.set(dir, { branch, expiresAt: Date.now() + CACHE_TTL_MS });
			return branch;
		})
		.finally(() => inFlight.delete(dir));

	inFlight.set(dir, lookup);
	return lookup;
}

async function lookupGitBranch(cwd: string): Promise<string | null> {
	const branch = (await git(cwd, ["branch", "--show-current"])).trim();
	if (branch) return branch;

	const shortHead = (await git(cwd, ["rev-parse", "--short", "HEAD"])).trim();
	return shortHead ? `@${shortHead}` : null;
}

function git(cwd: string, args: string[]): Promise<string> {
	return new Promise((resolve) => {
		execFile("git", args, { cwd, timeout: 1000 }, (err, stdout) => {
			resolve(err ? "" : String(stdout ?? ""));
		});
	});
}
