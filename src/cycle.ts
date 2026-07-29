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

	if (phase === TimerPhase.Focus) {
		return { index: state.completedFocusSessions + 1, total: sessionsBeforeLongBreak };
	}
	if (BREAK_PHASES.includes(phase)) {
		return { index: Math.max(1, state.completedFocusSessions), total: sessionsBeforeLongBreak };
	}
	return undefined;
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
