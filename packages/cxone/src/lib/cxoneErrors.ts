/**
 * Shared failure handling for CXone nodes that expose an Error branch.
 */

export const DEFAULT_TIMEOUT_MS = 8000;
const MAX_MESSAGE_LENGTH = 200;

export interface ICxoneFailure {
	ok: false;
	status: number | null;
	message: string;
}

/** Returns a usable timeout in ms: the configured value if it is a positive number, otherwise the default. */
export function resolveTimeout(value: unknown): number {
	const n = Number(value);
	return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_TIMEOUT_MS;
}

/**
 * Converts any thrown error into the failure object stored for flow authors.
 * Never includes request URLs, headers, bodies or response bodies, so no secrets can leak.
 */
export function toFailure(err: any, timeoutMs: number): ICxoneFailure {
	const status = typeof err?.response?.status === "number" ? err.response.status : null;
	const isTimeout = err?.code === "ECONNABORTED" || err?.code === "ETIMEDOUT" || /timeout/i.test(String(err?.message || ""));

	let message: string;
	if (isTimeout) {
		message = `CXone request timed out after ${timeoutMs}ms`;
	} else {
		message = String(err?.message || "Unknown error");
	}
	if (message.length > MAX_MESSAGE_LENGTH) {
		message = message.substring(0, MAX_MESSAGE_LENGTH);
	}

	return { ok: false, status: isTimeout ? null : status, message };
}
