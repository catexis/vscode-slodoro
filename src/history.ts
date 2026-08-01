import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { HISTORY_FILE_NAME, HISTORY_RETENTION_DAYS, HistoryEntry, TimerPhase } from './types';
import { logDebug, logError } from './log';

/**
 * Completed phases are appended to a JSON file next to the timer state, for the same reason the
 * state itself lives in a file: `globalState` is cached per window, so a phase finished by one
 * window would be invisible to the statistics shown in another one until it reloads.
 *
 * By default only *fully completed* phases are recorded — a phase ended by Stop/Skip and open-ended
 * manual focus never produce an entry, so "hours worked" is a sum of finished intervals. With
 * `slodoro.fullFocusTrackingEnabled` the timer additionally records partial focus intervals
 * (`complete: false`), which count towards the focused time but never towards the session count.
 */
let historyFilePath: string;
/**
 * Parsed entries plus the mtime they were parsed from. The sidebar re-renders once per second while
 * a phase runs and asks the statistics groups for their children each time, so an uncached
 * `loadHistory` meant parsing the whole file twice a second per window. Same gate as `state.ts`:
 * a `stat` in the common case, a parse only when someone actually wrote.
 */
let cachedEntries: HistoryEntry[] | undefined;
let cachedMtimeMs = -1;

export function initHistory(context: vscode.ExtensionContext): void {
	historyFilePath = path.join(context.globalStorageUri.fsPath, HISTORY_FILE_NAME);
	cachedEntries = undefined;
	cachedMtimeMs = -1;
	logDebug('History store initialised', { file: historyFilePath });
}

/** Cached read, for the statistics. Callers that are about to write must use `readEntries`. */
export function loadHistory(): HistoryEntry[] {
	if (!historyFilePath) {
		return [];
	}
	let mtimeMs: number;
	try {
		const stat = fs.statSync(historyFilePath, { throwIfNoEntry: false });
		if (!stat) {
			cachedEntries = [];
			cachedMtimeMs = -1;
			return cachedEntries;
		}
		mtimeMs = stat.mtimeMs;
	} catch (error) {
		logError('Failed to stat the history file', error);
		return cachedEntries ?? [];
	}

	if (cachedEntries && mtimeMs === cachedMtimeMs) {
		return cachedEntries;
	}
	cachedEntries = readEntries();
	cachedMtimeMs = mtimeMs;
	return cachedEntries;
}

/**
 * Uncached parse of the file. `recordCompletedPhase` must not go through the cache: mtime
 * resolution can be coarse, and unlike a stale timer state — which the next poll corrects — a
 * history entry written by another window inside the same mtime tick would be lost for good.
 */
function readEntries(): HistoryEntry[] {
	if (!historyFilePath) {
		return [];
	}
	try {
		if (!fs.existsSync(historyFilePath)) {
			return [];
		}
		const raw: unknown = JSON.parse(fs.readFileSync(historyFilePath, 'utf8'));
		if (!Array.isArray(raw)) {
			logError('Stored history is malformed; ignoring it');
			return [];
		}
		return raw.filter(isHistoryEntry);
	} catch (error) {
		logError('Failed to read the history file', error);
		return [];
	}
}

/**
 * Appends one recorded interval. The file is re-read immediately before writing so an entry written
 * by another window between our last read and this write is not clobbered. `complete: false` marks
 * a partial focus interval written by full focus tracking.
 */
export function recordCompletedPhase(
	phase: TimerPhase,
	seconds: number,
	options?: { complete?: boolean },
): void {
	if (!historyFilePath || seconds <= 0) {
		return;
	}
	const entry: HistoryEntry = { phase, endedAt: Date.now(), seconds: Math.round(seconds) };
	if (options?.complete === false) {
		entry.complete = false;
	}
	const entries = prune([...readEntries(), entry]);

	try {
		fs.writeFileSync(historyFilePath, JSON.stringify(entries), 'utf8');
		cachedEntries = entries;
		cachedMtimeMs = fs.statSync(historyFilePath).mtimeMs;
		logDebug('Phase interval recorded', {
			phase,
			seconds: entry.seconds,
			complete: entry.complete !== false,
			entries: entries.length,
		});
	} catch (error) {
		logError('Failed to write the history file', error);
	}
}

/** Drops entries older than the retention window so the file cannot grow without bound. */
function prune(entries: HistoryEntry[]): HistoryEntry[] {
	const cutoff = Date.now() - HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
	return entries.filter((entry) => entry.endedAt >= cutoff);
}

function isHistoryEntry(value: unknown): value is HistoryEntry {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const candidate = value as Record<string, unknown>;
	return (
		typeof candidate.phase === 'string' &&
		Object.values(TimerPhase).includes(candidate.phase as TimerPhase) &&
		typeof candidate.endedAt === 'number' &&
		typeof candidate.seconds === 'number'
	);
}
