import * as vscode from 'vscode';

let channel: vscode.LogOutputChannel | undefined;
let windowTag = '';

/**
 * A `LogOutputChannel` (rather than a plain OutputChannel) so VS Code adds timestamps and the
 * user can raise the level to Debug/Trace from the output view without a rebuild.
 */
export function createLogChannel(windowId: string): vscode.LogOutputChannel {
	channel = vscode.window.createOutputChannel('Slodoro', { log: true });
	// Several windows write into their own copy of the same channel name; the tag makes it
	// possible to tell which window logged what when diagnosing cross-window issues.
	windowTag = windowId.slice(0, 6);
	return channel;
}

function format(message: string, data?: Record<string, unknown>): string {
	const suffix = data
		? ' ' +
			Object.entries(data)
				.map(([key, value]) => `${key}=${value === undefined ? '-' : String(value)}`)
				.join(' ')
		: '';
	return `[${windowTag}] ${message}${suffix}`;
}

export function logInfo(message: string, data?: Record<string, unknown>): void {
	channel?.info(format(message, data));
}

export function logDebug(message: string, data?: Record<string, unknown>): void {
	channel?.debug(format(message, data));
}

export function logTrace(message: string, data?: Record<string, unknown>): void {
	channel?.trace(format(message, data));
}

export function logWarn(message: string, data?: Record<string, unknown>): void {
	channel?.warn(format(message, data));
}

export function logError(message: string, error?: unknown): void {
	channel?.error(format(message) + (error === undefined ? '' : `: ${String(error)}`));
}
