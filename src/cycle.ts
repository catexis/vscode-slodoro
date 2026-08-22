import { getConfig } from './config';
import { BREAK_PHASES, TimerPhase, TimerState, phaseLabel } from './types';

/** The phase a `Paused`/`Awaiting` state is about, or the running phase itself. */
export function effectivePhase(state: TimerState): TimerPhase {
	if (state.phase === TimerPhase.Paused) {
		return state.phaseBeforePause ?? TimerPhase.Focus;
	}
	if (state.phase === TimerPhase.Awaiting) {
		return state.pendingNext ?? TimerPhase.Focus;
	}
	return state.phase;
}

/**
 * Position of a phase inside the current long-break cycle, e.g. `3/4` for the third focus of
 * four. Breaks are numbered after the focus session they follow, so "focus 3/4" is succeeded by
 * "short break 3/4".
 */
export function cyclePosition(state: TimerState): { index: number; total: number } | undefined {
	const { sessionsBeforeLongBreak } = getConfig();
	const phase = effectivePhase(state);

	// Both indices are taken modulo the cycle length: `completedFocusSessions` can sit *on* the
	// boundary (4 of 4) while the long break that would reset it has not run yet — declined,
	// skipped, or still on offer — and "Focus 5/4" is never a thing.
	if (phase === TimerPhase.Focus) {
		return {
			index: (state.completedFocusSessions % sessionsBeforeLongBreak) + 1,
			total: sessionsBeforeLongBreak,
		};
	}
	if (BREAK_PHASES.includes(phase)) {
		// A break is numbered after the focus session it follows, so it shows the cycle progress
		// itself — `Math.max(1, …)` covers a break started from a fresh cycle counter.
		const { done, total } = cycleProgress(state);
		return { index: Math.max(1, done), total };
	}
	return undefined;
}

/**
 * How many focus sessions of the current cycle are done, `{ done, total }` — the number every
 * surface must render, and the one `cyclePosition` counts from.
 *
 * `completedFocusSessions` is only reset by a long break that actually *runs*, so it can grow past
 * the cycle length whenever one never does: `slodoro.longBreakEnabled` is off, or the cycle length
 * was lowered mid-cycle. Rendering it raw made the sidebar dots (clamped at the cycle length) and
 * the phase label (taken modulo it) disagree — `●●●● 4/4` next to `Start focus 3/4`. Taking
 * `(done - 1) % total + 1` keeps a full cycle reading `4/4` while the long break is still due,
 * instead of collapsing to `0/4`.
 */
export function cycleProgress(state: TimerState): { done: number; total: number } {
	const total = getConfig().sessionsBeforeLongBreak;
	const completed = state.completedFocusSessions;
	return { done: completed === 0 ? 0 : ((completed - 1) % total) + 1, total };
}

/**
 * The phase a fresh Start should begin. A long break stays *due* until it actually runs, so
 * declining it (or stopping a manual focus started instead of it) offers the long break again
 * rather than a fifth focus session in a cycle of four. `resetSession` is the way out.
 */
export function nextDuePhase(state: TimerState): TimerPhase {
	const { sessionsBeforeLongBreak, longBreakEnabled } = getConfig();
	const longBreakDue =
		longBreakEnabled &&
		state.completedFocusSessions > 0 &&
		state.completedFocusSessions % sessionsBeforeLongBreak === 0;
	return longBreakDue ? TimerPhase.LongBreak : TimerPhase.Focus;
}

/** `"Focus 3/4"` — the phase together with its position, for the status bar and notifications. */
export function describePhase(
	state: TimerState,
	phase: TimerPhase = effectivePhase(state),
): string {
	const position = cyclePosition({ ...state, phase, phaseBeforePause: null, pendingNext: null });
	return position ? `${phaseLabel(phase)} ${position.index}/${position.total}` : phaseLabel(phase);
}

export function formatDuration(totalSeconds: number): string {
	const seconds = Math.max(0, totalSeconds);
	const minutes = Math.floor(seconds / 60);
	return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function remainingSeconds(state: TimerState): number {
	if (state.phase === TimerPhase.Paused) {
		return Math.max(0, state.frozenRemaining ?? 0);
	}
	if (state.endTimestamp === null) {
		return 0;
	}
	return Math.max(0, Math.round((state.endTimestamp - Date.now()) / 1000));
}
