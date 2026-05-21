const REDACTED = "[REDACTED]";
const ARG_VALUE_FLAGS = new Set(["-c", "-s", "-t"]);

const SECRET_PATTERNS: RegExp[] = [
	/github_pat_[A-Za-z0-9_]{20,}/g,
	/gh[opsu]_[A-Za-z0-9_]{20,}/g,
	/sk-[A-Za-z0-9_-]{20,}/g,
	/xox[baprs]-[A-Za-z0-9-]{10,}/g,
	/AKIA[0-9A-Z]{16}/g,
	/AIza[0-9A-Za-z_-]{35}/g,
	/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
	/-----BEGIN (?:RSA |EC |OPENSSH |DSA |PRIVATE )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA |PRIVATE )?PRIVATE KEY-----/g,
];

const KEY_VALUE_PATTERNS: RegExp[] = [
	/(\b(?:access[_-]?token|api[_-]?key|client[_-]?secret|password|passwd|secret|token)=)[^\s"'&]+/gi,
	/("(?:access[_-]?token|api[_-]?key|client[_-]?secret|password|passwd|secret|token)"\s*:\s*")[^"]+"/gi,
	/(\bAuthorization:\s*Bearer\s+)[^\s"']+/gi,
];

export function redactLog(value: unknown): string {
	const text = value instanceof Error ? `${value.name}: ${value.message}` : String(value);
	return redactText(text);
}

export function redactArgs(args: readonly string[]): string {
	return args.map((arg, index) => {
		const previous = args[index - 1];
		if (previous && ARG_VALUE_FLAGS.has(previous)) return "<value>";
		return redactText(arg);
	}).join(" ");
}

function redactText(value: string): string {
	let out = value;
	for (const pattern of SECRET_PATTERNS) {
		out = out.replace(pattern, REDACTED);
	}
	for (const pattern of KEY_VALUE_PATTERNS) {
		out = out.replace(pattern, `$1${REDACTED}`);
	}
	return out;
}
