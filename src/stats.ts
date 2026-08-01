import { BREAK_PHASES, FOCUS_PHASES, HistoryEntry, TimerPhase } from './types';
import { loadHistory } from './history';

export interface StatsSummary {
	/** Number of fully completed focus sessions in the period. */
	focusSessions: number;
	focusSeconds: number;
	breakSeconds: number;
}

/** Local midnight of the current day. */
export function startOfToday(): number {
	const now = new Date();
	return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

/** Local midnight of the current week's Monday. */
export function startOfWeek(): number {
	const now = new Date();
	// getDay() is 0 for Sunday, which is the *last* day of the week here.
	const daysSinceMonday = (now.getDay() + 6) % 7;
	return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysSinceMonday).getTime();
}

export function summarize(entries: HistoryEntry[], from: number): StatsSummary {
	const summary: StatsSummary = { focusSessions: 0, focusSeconds: 0, breakSeconds: 0 };

	for (const entry of entries) {
		if (entry.endedAt < from) {
			continue;
		}
		if (FOCUS_PHASES.includes(entry.phase)) {
			// Partial intervals (full focus tracking: manual focus, a phase cut short, a segment
			// ended by a pause) add to the focused time but are not sessions — a session is still a
			// focus phase that ran to its end.
			if (entry.phase === TimerPhase.Focus && entry.complete !== false) {
				summary.focusSessions++;
			}
			summary.focusSeconds += entry.seconds;
		} else if (BREAK_PHASES.includes(entry.phase)) {
			summary.breakSeconds += entry.seconds;
		}
	}

	return summary;
}

export function summarizeToday(): StatsSummary {
	return summarize(loadHistory(), startOfToday());
}

export function summarizeWeek(): StatsSummary {
	return summarize(loadHistory(), startOfWeek());
}

/** `"2 h 15 min"` — statistics are read in hours, unlike the countdown's `mm:ss`. */
export function formatWorked(totalSeconds: number): string {
	const minutes = Math.round(Math.max(0, totalSeconds) / 60);
	const hours = Math.floor(minutes / 60);
	if (hours === 0) {
		return `${minutes} min`;
	}
	return `${hours} h ${minutes % 60} min`;
}

export function describeSummary(summary: StatsSummary): string {
	if (summary.focusSessions === 0 && summary.breakSeconds === 0) {
		return 'nothing completed yet';
	}
	const sessions = `${summary.focusSessions} focus session${summary.focusSessions === 1 ? '' : 's'}`;
	return `${sessions} · ${formatWorked(summary.focusSeconds)} focused · ${formatWorked(summary.breakSeconds)} on breaks`;
}
