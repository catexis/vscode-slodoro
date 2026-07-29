export enum TimerPhase {
	Idle = 'Idle',
	Focus = 'Focus',
	ShortBreak = 'ShortBreak',
	LongBreak = 'LongBreak',
	ManualFocus = 'ManualFocus',
	Paused = 'Paused',
	/**
	 * A phase finished and the next one is offered but not started yet. The offer lives in the
	 * state (see `pendingNext`) instead of only inside a notification promise, so a dismissed or
	 * ignored notification can never strand the timer.
	 */
	Awaiting = 'Awaiting',
}

export interface TimerState {
	phase: TimerPhase;
	endTimestamp: number | null;
	frozenRemaining: number | null;
	/** Position inside the current long-break cycle: number of focus sessions already done. */
	completedFocusSessions: number;
	totalCompletedFocusSessions: number;
	phaseBeforePause: TimerPhase | null;
	/** Phase offered to the user while `phase === Awaiting`. */
	pendingNext: TimerPhase | null;
	/**
	 * Identifies the window that runs the current phase. Only that window advances the phase and
	 * talks to Slack, so a user with N windows open sees one "Start break?" prompt instead of N.
	 */
	ownerId: string | null;
	/** `Date.now()` of the owner's last write. A stale heartbeat lets another window take over. */
	ownerHeartbeat: number;
	/** Incremented on every write; lets a window ignore a state older than the one it holds. */
	revision: number;
}

/** Phases with a running countdown (an active `endTimestamp` and interval). */
export const RUNNING_PHASES: readonly TimerPhase[] = [
	TimerPhase.Focus,
	TimerPhase.ShortBreak,
	TimerPhase.LongBreak,
];

export const BREAK_PHASES: readonly TimerPhase[] = [TimerPhase.ShortBreak, TimerPhase.LongBreak];

/** Phases during which Slack shows the focus status and DND is on. */
export const FOCUS_PHASES: readonly TimerPhase[] = [TimerPhase.Focus, TimerPhase.ManualFocus];

/** How long an owner's heartbeat may be silent before another window claims the phase. */
export const OWNER_STALE_MS = 15_000;

export interface SlodoroConfig {
	focusDuration: number;
	shortBreakDuration: number;
	longBreakDuration: number;
	sessionsBeforeLongBreak: number;
	longBreakEnabled: boolean;
	slackStatusText: string;
	slackStatusEmoji: string;
}

export const GLOBAL_STATE_TIMER_KEY = 'slodoro.timerState';
export const SECRET_STORAGE_SLACK_TOKEN_KEY = 'slodoro.slackToken';
/** Shared, cross-window state file inside the extension's global storage directory. */
export const STATE_FILE_NAME = 'timer-state.json';

export const COMMANDS = {
	SHOW_MENU: 'slodoro-code.showMenu',
	START: 'slodoro-code.start',
	PAUSE: 'slodoro-code.pause',
	STOP: 'slodoro-code.stop',
	SKIP: 'slodoro-code.skip',
	MANUAL_FOCUS_ON: 'slodoro-code.manualFocusOn',
	MANUAL_FOCUS_OFF: 'slodoro-code.manualFocusOff',
	RESET_SESSION: 'slodoro-code.resetSession',
	SET_SLACK_TOKEN: 'slodoro-code.setSlackToken',
	START_PENDING: 'slodoro-code.startPending',
	SHOW_LOG: 'slodoro-code.showLog',
} as const;

/** Human-readable phase label used in the status bar, notifications and logs. */
export function phaseLabel(phase: TimerPhase): string {
	switch (phase) {
		case TimerPhase.Focus:
			return 'Focus';
		case TimerPhase.ShortBreak:
			return 'Short break';
		case TimerPhase.LongBreak:
			return 'Long break';
		case TimerPhase.ManualFocus:
			return 'Manual focus';
		case TimerPhase.Paused:
			return 'Paused';
		case TimerPhase.Awaiting:
			return 'Waiting';
		case TimerPhase.Idle:
			return 'Idle';
	}
}
