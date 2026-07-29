import * as vscode from 'vscode';
import { TimerPhase, TimerState, GLOBAL_STATE_TIMER_KEY } from './types';

let extensionContext: vscode.ExtensionContext;

export function initState(context: vscode.ExtensionContext): void {
	extensionContext = context;
	extensionContext.globalState.setKeysForSync([GLOBAL_STATE_TIMER_KEY]);
}

export function saveState(state: TimerState): Thenable<void> {
	return Promise.resolve(extensionContext.globalState.update(GLOBAL_STATE_TIMER_KEY, state));
}

/**
 * Guards against state written by an older extension version (or a corrupted
 * Settings Sync payload) reaching the timer with a missing/renamed field.
 */
function isTimerState(value: unknown): value is TimerState {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const candidate = value as Record<string, unknown>;
	const isNullableNumber = (v: unknown) => v === null || typeof v === 'number';

	return (
		typeof candidate.phase === 'string' &&
		Object.values(TimerPhase).includes(candidate.phase as TimerPhase) &&
		isNullableNumber(candidate.endTimestamp) &&
		isNullableNumber(candidate.frozenRemaining) &&
		typeof candidate.completedFocusSessions === 'number' &&
		(candidate.phaseBeforePause === null || typeof candidate.phaseBeforePause === 'string')
	);
}

export function loadState(): TimerState | undefined {
	const raw = extensionContext.globalState.get<unknown>(GLOBAL_STATE_TIMER_KEY);
	return isTimerState(raw) ? raw : undefined;
}

export function clearState(): Thenable<void> {
	return Promise.resolve(extensionContext.globalState.update(GLOBAL_STATE_TIMER_KEY, undefined));
}
