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
	/**
	 * Full length of the current phase, captured when it started. Statistics use it instead of the
	 * current setting so changing a duration mid-phase cannot rewrite what was already worked.
	 */
	phaseDurationSeconds: number | null;
	/**
	 * `Date.now()` of the moment the current focus segment started (phase start, resume from pause,
	 * manual focus on). Full focus tracking measures elapsed time from here, so a paused stretch is
	 * never counted; `null` outside a focus phase.
	 */
	phaseStartedAt: number | null;
}

/** One recorded phase, as stored in the history file and aggregated by `stats.ts`. */
export interface HistoryEntry {
	phase: TimerPhase;
	/** `Date.now()` of the moment the phase completed. */
	endedAt: number;
	/** Length of the recorded interval in seconds. */
	seconds: number;
	/**
	 * `false` for a partial interval recorded by full focus tracking (a focus phase cut short, a
	 * segment ended by a pause, manual focus). Absent means a fully completed phase — entries
	 * written before full focus tracking existed are all complete.
	 */
	complete?: boolean;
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
	slackEnabled: boolean;
	slackStatusText: string;
	slackStatusEmoji: string;
	dailyStatsEnabled: boolean;
	weeklyStatsEnabled: boolean;
	osNotificationsEnabled: boolean;
	/**
	 * Show the editor notification offering the next phase. When off, the pending phase is still
	 * rendered by the status bar and the sidebar, so the session can always be continued.
	 */
	phaseNotificationsEnabled: boolean;
	/**
	 * Count *all* focus time in the statistics — including manual focus and focus cut short by
	 * Stop/Skip — instead of only fully completed focus phases. Off by default.
	 */
	fullFocusTrackingEnabled: boolean;
}

export const GLOBAL_STATE_TIMER_KEY = 'slodoro.timerState';
export const SECRET_STORAGE_SLACK_TOKEN_KEY = 'slodoro.slackToken';
/** Shared, cross-window state file inside the extension's global storage directory. */
export const STATE_FILE_NAME = 'timer-state.json';
/** Shared, cross-window history of completed phases, next to the state file. */
export const HISTORY_FILE_NAME = 'history.json';
/** History older than this is dropped on write; a week of statistics needs far less. */
export const HISTORY_RETENTION_DAYS = 90;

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
	SHOW_DAY_STATS: 'slodoro-code.showDayStats',
	SHOW_WEEK_STATS: 'slodoro-code.showWeekStats',
	OPEN_SETTINGS: 'slodoro-code.openSettings',
	REFRESH_VIEW: 'slodoro-code.refreshView',
} as const;

/** Id of the sidebar tree view (`contributes.views` in `package.json`). */
export const VIEW_ID = 'slodoro.panel';
/**
 * Context key mirroring `TimerState.phase`, set on every state change so the view's toolbar
 * buttons can be shown per phase through `when` clauses instead of being toggled from code.
 */
export const PHASE_CONTEXT_KEY = 'slodoro.phase';
/**
 * Mirrors `slodoro.slackEnabled`, so the Slack entries in the view's menu can be hidden by the same
 * condition the tree hides them under instead of the two drifting apart.
 */
export const SLACK_ENABLED_CONTEXT_KEY = 'slodoro.slackEnabled';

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
