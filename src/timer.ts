import * as vscode from 'vscode';
import { RUNNING_PHASES, TimerPhase, TimerState } from './types';
import { getConfig } from './config';
import { saveState } from './state';
import { activateFocus, deactivateFocus } from './slackIntegration';
import { promptBreakStart, promptFocusStart } from './notifications';

const TICK_MS = 1000;

function idleState(): TimerState {
	return {
		phase: TimerPhase.Idle,
		endTimestamp: null,
		frozenRemaining: null,
		completedFocusSessions: 0,
		totalCompletedFocusSessions: 0,
		phaseBeforePause: null,
		ownerId: undefined,
	};
}

export class PomodoroTimer {
	private state: TimerState;
	private intervalHandle: ReturnType<typeof setInterval> | undefined;
	/**
	 * Set while a phase-transition prompt is open. The phase intentionally stays `Focus`/
	 * `*Break` then (so the Slack status keeps applying, per spec), which would otherwise let
	 * `skip()` re-enter `onPhaseComplete` and double-count the session.
	 */
	private awaitingDecision = false;
	/**
	 * Bumped whenever the session is cancelled from outside. A prompt that resolves after its
	 * epoch changed is stale — `stop()` must win over a late "Yes" that would start a break
	 * for a session the user already ended.
	 */
	private decisionEpoch = 0;
	private readonly stateChangeEmitter = new vscode.EventEmitter<TimerState>();
	readonly onDidChangeState = this.stateChangeEmitter.event;

	constructor(
		private readonly windowId: string,
		initialState?: TimerState,
	) {
		this.state = initialState ?? idleState();
		if (this.state.endTimestamp !== null) {
			this.ensureInterval();
		}
	}

	/** True when this window owns the running phase and may advance it / call Slack. */
	private isOwner(): boolean {
		// Legacy state (or state written before ownership existed) has no owner — claim it
		// rather than leaving the phase stuck with nobody to complete it.
		return this.state.ownerId === undefined || this.state.ownerId === this.windowId;
	}

	getState(): TimerState {
		return this.state;
	}

	dispose(): void {
		this.stopInterval();
		this.stateChangeEmitter.dispose();
	}

	start(): void {
		if (this.awaitingDecision) {
			return;
		}
		const config = getConfig();

		if (this.state.phase === TimerPhase.Idle || this.state.phase === TimerPhase.ManualFocus) {
			// Перехват ручного режима: активный бессрочный фокус заменяется таймером Pomodoro.
			this.beginPhase(TimerPhase.Focus, config.focusDuration * 60);
			void activateFocus(config.focusDuration);
			return;
		}

		if (this.state.phase === TimerPhase.Paused) {
			const remainingSeconds = this.state.frozenRemaining ?? 0;
			const resumedPhase = this.state.phaseBeforePause ?? TimerPhase.Focus;

			this.setState({
				phase: resumedPhase,
				endTimestamp: Date.now() + remainingSeconds * 1000,
				frozenRemaining: null,
				phaseBeforePause: null,
				ownerId: this.windowId,
			});
			this.ensureInterval();

			if (resumedPhase === TimerPhase.Focus) {
				void activateFocus(Math.ceil(remainingSeconds / 60));
			}
		}
	}

	pause(): void {
		if (this.awaitingDecision || !RUNNING_PHASES.includes(this.state.phase)) {
			return;
		}

		const remainingSeconds = this.state.endTimestamp
			? Math.max(0, Math.round((this.state.endTimestamp - Date.now()) / 1000))
			: 0;

		this.stopInterval();
		this.setState({
			phase: TimerPhase.Paused,
			phaseBeforePause: this.state.phase,
			endTimestamp: null,
			frozenRemaining: remainingSeconds,
		});
	}

	/**
	 * Pause triggered by VS Code shutting down, not by the user. A follower window closing
	 * must not pause a session that another window is still running.
	 */
	pauseOnShutdown(): void {
		if (this.isOwner()) {
			this.pause();
		}
	}

	stop(): void {
		if (this.state.phase === TimerPhase.Idle) {
			return;
		}

		this.decisionEpoch++;
		this.stopInterval();
		this.setState({
			...idleState(),
			totalCompletedFocusSessions: this.state.totalCompletedFocusSessions,
		});
		void deactivateFocus();
	}

	skip(): void {
		if (this.awaitingDecision || !RUNNING_PHASES.includes(this.state.phase)) {
			return;
		}
		void this.onPhaseComplete();
	}

	manualFocusOn(): void {
		if (this.state.phase !== TimerPhase.Idle) {
			return;
		}

		this.setState({
			phase: TimerPhase.ManualFocus,
			endTimestamp: null,
			frozenRemaining: null,
			phaseBeforePause: null,
			ownerId: this.windowId,
		});
		void activateFocus(null);
	}

	manualFocusOff(): void {
		if (this.state.phase !== TimerPhase.ManualFocus) {
			return;
		}

		this.setState({ phase: TimerPhase.Idle, endTimestamp: null, frozenRemaining: null });
		void deactivateFocus();
	}

	resetSession(): void {
		this.setState({ completedFocusSessions: 0 });
	}

	/** Reconciles local state with a state loaded from `globalState` (e.g. on window focus). */
	syncFromExternal(state: TimerState): void {
		if (this.awaitingDecision) {
			// This window is mid-transition and holds the authoritative state; adopting the
			// stored (pre-transition) state here would resurrect the phase we just ended.
			return;
		}
		this.state = state;
		if (state.endTimestamp !== null) {
			this.ensureInterval();
		} else {
			this.stopInterval();
		}
		this.stateChangeEmitter.fire(this.state);
	}

	private beginPhase(phase: TimerPhase, durationSeconds: number): void {
		this.setState({
			phase,
			endTimestamp: Date.now() + durationSeconds * 1000,
			frozenRemaining: null,
			phaseBeforePause: null,
			ownerId: this.windowId,
		});
		this.ensureInterval();
	}

	private ensureInterval(): void {
		if (this.intervalHandle) {
			return;
		}
		this.intervalHandle = setInterval(() => this.tick(), TICK_MS);
	}

	private stopInterval(): void {
		if (this.intervalHandle) {
			clearInterval(this.intervalHandle);
			this.intervalHandle = undefined;
		}
	}

	private setState(partial: Partial<TimerState>): void {
		this.state = { ...this.state, ...partial };
		void saveState(this.state);
		this.stateChangeEmitter.fire(this.state);
	}

	private tick(): void {
		if (this.state.endTimestamp === null) {
			return;
		}

		const remaining = this.state.endTimestamp - Date.now();
		if (remaining <= 0) {
			if (!this.isOwner()) {
				// A follower window stops counting and waits for the owner's decision, which
				// arrives via `syncFromExternal` on the next window focus.
				this.stopInterval();
				this.stateChangeEmitter.fire(this.state);
				return;
			}
			void this.onPhaseComplete();
			return;
		}

		this.stateChangeEmitter.fire(this.state);
	}

	private async onPhaseComplete(): Promise<void> {
		this.stopInterval();
		const phase = this.state.phase;

		if (!RUNNING_PHASES.includes(phase)) {
			return;
		}

		this.awaitingDecision = true;
		try {
			if (phase === TimerPhase.Focus) {
				await this.onFocusComplete();
			} else {
				await this.onBreakComplete();
			}
		} finally {
			this.awaitingDecision = false;
		}
	}

	private async onFocusComplete(): Promise<void> {
		const config = getConfig();
		const completedFocusSessions = this.state.completedFocusSessions + 1;
		const totalCompletedFocusSessions = (this.state.totalCompletedFocusSessions ?? 0) + 1;
		const isLongBreak =
			config.longBreakEnabled && completedFocusSessions % config.sessionsBeforeLongBreak === 0;

		this.setState({ completedFocusSessions, totalCompletedFocusSessions });

		const epoch = this.decisionEpoch;
		const shouldStartBreak = await promptBreakStart(isLongBreak ? 'long' : 'short');

		if (epoch !== this.decisionEpoch) {
			return; // Session was stopped while the prompt was open; `stop()` already cleaned up.
		}

		void deactivateFocus();

		if (!shouldStartBreak) {
			this.setState({ phase: TimerPhase.Idle, endTimestamp: null });
			return;
		}

		const freshConfig = getConfig();
		if (isLongBreak) {
			this.beginPhase(TimerPhase.LongBreak, freshConfig.longBreakDuration * 60);
		} else {
			this.beginPhase(TimerPhase.ShortBreak, freshConfig.shortBreakDuration * 60);
		}
	}

	private async onBreakComplete(): Promise<void> {
		const epoch = this.decisionEpoch;
		const shouldStartFocus = await promptFocusStart();

		if (epoch !== this.decisionEpoch) {
			return; // Session was stopped while the prompt was open.
		}

		if (!shouldStartFocus) {
			this.setState({ phase: TimerPhase.Idle, endTimestamp: null });
			return;
		}

		const config = getConfig();
		this.beginPhase(TimerPhase.Focus, config.focusDuration * 60);
		void activateFocus(config.focusDuration);
	}
}
