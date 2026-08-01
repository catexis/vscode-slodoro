import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { GLOBAL_STATE_TIMER_KEY, STATE_FILE_NAME, TimerPhase, TimerState } from './types';
import { logDebug, logError, logTrace } from './log';

/**
 * The timer state lives in a JSON file inside the extension's global storage rather than in
 * `globalState`: `globalState` is cached per window and updates written by one window are not
 * visible to another until it reloads, which used to leave a second workspace window rendering a
 * phase nobody would ever advance. A file plus an mtime check gives every window the same
 * authoritative state within one tick.
 */
let stateFilePath: string;
/** mtime of the last file content this process read or wrote — the poll's cheap change gate. */
let lastSeenMtimeMs = 0;

export function initState(context: vscode.ExtensionContext): void {
	const dir = context.globalStorageUri.fsPath;
	stateFilePath = path.join(dir, STATE_FILE_NAME);

	try {
		fs.mkdirSync(dir, { recursive: true });
	} catch (error) {
		logError('Failed to create the global storage directory', error);
	}

	migrateFromGlobalState(context);
	logDebug('State store initialised', { file: stateFilePath });
}

/** Carries over a state written by a version that persisted into `globalState`. */
function migrateFromGlobalState(context: vscode.ExtensionContext): void {
	const legacy = context.globalState.get<unknown>(GLOBAL_STATE_TIMER_KEY);
	if (legacy === undefined) {
		return;
	}
	void context.globalState.update(GLOBAL_STATE_TIMER_KEY, undefined);

	if (!fs.existsSync(stateFilePath) && isTimerStateLike(legacy)) {
		logDebug('Migrating timer state from globalState into the shared state file');
		saveState(normalize(legacy));
	}
}

export function saveState(state: TimerState): void {
	if (!stateFilePath) {
		return;
	}
	try {
		fs.writeFileSync(stateFilePath, JSON.stringify(state), 'utf8');
		lastSeenMtimeMs = fs.statSync(stateFilePath).mtimeMs;
		logTrace('State written', {
			phase: state.phase,
			revision: state.revision,
			owner: state.ownerId ?? 'none',
		});
	} catch (error) {
		logError('Failed to write the timer state', error);
	}
}

export function loadState(): TimerState | undefined {
	if (!stateFilePath) {
		return undefined;
	}
	try {
		if (!fs.existsSync(stateFilePath)) {
			return undefined;
		}
		lastSeenMtimeMs = fs.statSync(stateFilePath).mtimeMs;
		const raw: unknown = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
		if (!isTimerStateLike(raw)) {
			logError('Stored timer state is malformed; ignoring it');
			return undefined;
		}
		return normalize(raw);
	} catch (error) {
		logError('Failed to read the timer state', error);
		return undefined;
	}
}

/**
 * Returns the stored state only when another process wrote it after our last read/write, so the
 * per-second poll costs a `stat` instead of a parse in the common case.
 */
export function loadStateIfChanged(): TimerState | undefined {
	if (!stateFilePath) {
		return undefined;
	}
	try {
		const stat = fs.statSync(stateFilePath, { throwIfNoEntry: false });
		if (!stat || stat.mtimeMs === lastSeenMtimeMs) {
			return undefined;
		}
	} catch {
		return undefined;
	}
	return loadState();
}

export function clearState(): void {
	if (!stateFilePath) {
		return;
	}
	try {
		fs.rmSync(stateFilePath, { force: true });
		lastSeenMtimeMs = 0;
		logDebug('State file cleared');
	} catch (error) {
		logError('Failed to clear the timer state', error);
	}
}

/**
 * Guards against state written by an older extension version reaching the timer with a
 * missing/renamed field.
 */
function isTimerStateLike(value: unknown): boolean {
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
		typeof candidate.completedFocusSessions === 'number'
	);
}

/** Fills in fields added after the state was first persisted. */
function normalize(value: unknown): TimerState {
	const raw = value as Record<string, unknown>;
	const phase = raw.phase as TimerPhase;

	return {
		phase,
		endTimestamp: (raw.endTimestamp as number | null) ?? null,
		frozenRemaining: (raw.frozenRemaining as number | null) ?? null,
		completedFocusSessions: (raw.completedFocusSessions as number) ?? 0,
		totalCompletedFocusSessions: (raw.totalCompletedFocusSessions as number) ?? 0,
		phaseBeforePause: (raw.phaseBeforePause as TimerPhase | null) ?? null,
		pendingNext: (raw.pendingNext as TimerPhase | null) ?? null,
		ownerId: (raw.ownerId as string | null) ?? null,
		ownerHeartbeat: (raw.ownerHeartbeat as number) ?? 0,
		revision: (raw.revision as number) ?? 0,
		phaseDurationSeconds: (raw.phaseDurationSeconds as number | null) ?? null,
		phaseStartedAt: (raw.phaseStartedAt as number | null) ?? null,
	};
}
