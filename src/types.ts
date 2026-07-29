export enum TimerPhase {
	Idle = 'Idle',
	Focus = 'Focus',
	ShortBreak = 'ShortBreak',
	LongBreak = 'LongBreak',
	ManualFocus = 'ManualFocus',
	Paused = 'Paused',
}

export interface TimerState {
	phase: TimerPhase;
	endTimestamp: number | null;
	frozenRemaining: number | null;
	completedFocusSessions: number;
	totalCompletedFocusSessions?: number;
	phaseBeforePause: TimerPhase | null;
	/**
	 * Identifies the window that started the current phase. Only that window advances the
	 * phase and talks to Slack; every other window renders the countdown read-only, so a
	 * user with N windows open sees one "Start break?" prompt instead of N.
	 */
	ownerId?: string;
}

/** Phases with a running countdown (an active `endTimestamp` and interval). */
export const RUNNING_PHASES: readonly TimerPhase[] = [
	TimerPhase.Focus,
	TimerPhase.ShortBreak,
	TimerPhase.LongBreak,
];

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
} as const;
