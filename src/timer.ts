import * as vscode from 'vscode';
import {
	FOCUS_PHASES,
	OWNER_STALE_MS,
	RUNNING_PHASES,
	SlodoroConfig,
	TimerPhase,
	TimerState,
	phaseLabel,
} from './types';
import { getConfig } from './config';
import { loadStateIfChanged, saveState } from './state';
import { activateFocus, deactivateFocus } from './slackIntegration';
import { promptNextPhase } from './notifications';
import { logDebug, logInfo, logTrace, logWarn } from './log';
import { describePhase, nextDuePhase, remainingSeconds } from './cycle';
import { recordCompletedPhase } from './history';

const TICK_MS = 1000;
/** How often the owning window refreshes its heartbeat in the shared state file. */
const HEARTBEAT_MS = 5000;

/** Fallback length for a phase started before the duration was persisted in the state. */
function configuredSeconds(phase: TimerPhase, config: SlodoroConfig): number {
	switch (phase) {
		case TimerPhase.ShortBreak:
			return config.shortBreakDuration * 60;
		case TimerPhase.LongBreak:
			return config.longBreakDuration * 60;
		default:
			return config.focusDuration * 60;
	}
}

export function idleState(): TimerState {
	return {
		phase: TimerPhase.Idle,
		endTimestamp: null,
		frozenRemaining: null,
		completedFocusSessions: 0,
		totalCompletedFocusSessions: 0,
		phaseBeforePause: null,
		pendingNext: null,
		ownerId: null,
		ownerHeartbeat: 0,
		revision: 0,
		phaseDurationSeconds: null,
		phaseStartedAt: null,
	};
}

export class PomodoroTimer {
	private state: TimerState;
	private intervalHandle: ReturnType<typeof setInterval> | undefined;
	private lastHeartbeat = 0;
	/**
	 * Bumped by every user action. A phase-transition prompt whose epoch changed while it was
	 * open is stale: the user already did something else, so its answer must be ignored. Nothing
	 * ever *blocks* on a prompt — an ignored notification used to leave the timer unresponsive.
	 */
	private decisionEpoch = 0;
	private readonly stateChangeEmitter = new vscode.EventEmitter<TimerState>();
	readonly onDidChangeState = this.stateChangeEmitter.event;

	constructor(
		private readonly windowId: string,
		initialState?: TimerState,
	) {
		this.state = initialState ?? idleState();
		// The interval also polls the shared state file, so it runs even while idle: another
		// window may start a session at any moment.
		this.intervalHandle = setInterval(() => this.tick(), TICK_MS);
	}

	getState(): TimerState {
		return this.state;
	}

	dispose(): void {
		if (this.intervalHandle) {
			clearInterval(this.intervalHandle);
			this.intervalHandle = undefined;
		}
		this.stateChangeEmitter.dispose();
	}

	/** True when this window may advance the phase and talk to Slack. */
	private isOwner(): boolean {
		return this.state.ownerId === null || this.state.ownerId === this.windowId;
	}

	private isOwnerStale(): boolean {
		return this.state.ownerId !== null && Date.now() - this.state.ownerHeartbeat > OWNER_STALE_MS;
	}

	start(): void {
		this.decisionEpoch++;
		const config = getConfig();

		switch (this.state.phase) {
			case TimerPhase.Awaiting:
				this.startPending();
				return;
			case TimerPhase.Paused: {
				const remaining = this.state.frozenRemaining ?? 0;
				const resumed = this.state.phaseBeforePause ?? TimerPhase.Focus;
				logInfo('Resuming paused phase', { phase: resumed, remaining });
				this.commit({
					phase: resumed,
					endTimestamp: Date.now() + remaining * 1000,
					frozenRemaining: null,
					phaseBeforePause: null,
					pendingNext: null,
					ownerId: this.windowId,
					// A new focus segment starts here; the one before the pause was already recorded.
					phaseStartedAt: Date.now(),
				});
				if (resumed === TimerPhase.Focus) {
					void activateFocus(Math.ceil(remaining / 60));
				}
				return;
			}
			case TimerPhase.Idle:
			case TimerPhase.ManualFocus: {
				// Starting a Pomodoro from manual mode intentionally replaces the open-ended focus.
				// A long break that was declined is still due, so it — not a focus session past the
				// end of the cycle — is what Start begins.
				const next = nextDuePhase(this.state);
				const seconds = configuredSeconds(next, config);
				logInfo('Starting phase', { from: this.state.phase, phase: next, seconds });
				// The manual focus this replaces is focus time too.
				this.recordFocusSegment(this.state.phase, false);
				this.beginPhase(next, seconds);
				return;
			}
			default:
				logDebug('Start ignored: a phase is already running', { phase: this.state.phase });
		}
	}

	/** Starts the phase offered after a completed one (`Awaiting`). */
	startPending(): void {
		if (this.state.phase !== TimerPhase.Awaiting || this.state.pendingNext === null) {
			logDebug('No pending phase to start', { phase: this.state.phase });
			return;
		}
		this.decisionEpoch++;
		const next = this.state.pendingNext;
		const config = getConfig();
		const minutes =
			next === TimerPhase.Focus
				? config.focusDuration
				: next === TimerPhase.LongBreak
					? config.longBreakDuration
					: config.shortBreakDuration;

		logInfo('Starting pending phase', { phase: next, minutes });
		this.beginPhase(next, minutes * 60);
	}

	pause(): void {
		if (!RUNNING_PHASES.includes(this.state.phase)) {
			logDebug('Pause ignored: no running phase', { phase: this.state.phase });
			return;
		}
		this.decisionEpoch++;
		const remaining = remainingSeconds(this.state);
		logInfo('Pausing', { phase: this.state.phase, remaining });
		// The segment worked so far is banked now; the rest is recorded when the resumed phase ends.
		this.recordFocusSegment(this.state.phase, false);
		this.commit({
			phase: TimerPhase.Paused,
			phaseBeforePause: this.state.phase,
			endTimestamp: null,
			frozenRemaining: remaining,
			ownerId: this.windowId,
			phaseStartedAt: null,
		});
	}

	/**
	 * Stops the current phase without resetting the long-break cycle: the user asked to end this
	 * interval, not to throw away the sessions already completed.
	 */
	stop(): void {
		if (this.state.phase === TimerPhase.Idle) {
			logDebug('Stop ignored: already idle');
			return;
		}
		this.decisionEpoch++;
		logInfo('Stopping current phase', {
			phase: this.state.phase,
			keptSessions: this.state.completedFocusSessions,
		});
		this.recordFocusSegment(this.state.phase, false);
		this.commit({
			phase: TimerPhase.Idle,
			endTimestamp: null,
			frozenRemaining: null,
			phaseBeforePause: null,
			pendingNext: null,
			ownerId: null,
			phaseStartedAt: null,
		});
		void deactivateFocus();
	}

	skip(): void {
		if (this.state.phase === TimerPhase.Awaiting) {
			// Nothing is running; skipping the offer means declining it.
			logInfo('Declining the pending phase', { pending: this.state.pendingNext });
			this.decisionEpoch++;
			this.commit({ phase: TimerPhase.Idle, pendingNext: null, ownerId: null });
			// Clears the focus status a postponed offer ("Later") may have kept alive.
			void deactivateFocus();
			return;
		}
		if (!RUNNING_PHASES.includes(this.state.phase)) {
			logDebug('Skip ignored: no running phase', { phase: this.state.phase });
			return;
		}
		this.decisionEpoch++;
		this.claimOwnership('skip requested in this window');
		this.completePhase('skipped');
	}

	manualFocusOn(): void {
		if (this.state.phase !== TimerPhase.Idle) {
			logDebug('Manual focus ignored: timer is busy', { phase: this.state.phase });
			return;
		}
		this.decisionEpoch++;
		logInfo('Manual focus on');
		this.commit({
			phase: TimerPhase.ManualFocus,
			endTimestamp: null,
			frozenRemaining: null,
			phaseBeforePause: null,
			pendingNext: null,
			ownerId: this.windowId,
			phaseDurationSeconds: null,
			phaseStartedAt: Date.now(),
		});
		void activateFocus(null);
	}

	manualFocusOff(): void {
		if (this.state.phase !== TimerPhase.ManualFocus) {
			return;
		}
		this.decisionEpoch++;
		logInfo('Manual focus off');
		this.recordFocusSegment(TimerPhase.ManualFocus, false);
		this.commit({
			phase: TimerPhase.Idle,
			endTimestamp: null,
			frozenRemaining: null,
			ownerId: null,
			phaseStartedAt: null,
		});
		void deactivateFocus();
	}

	/** Resets the position inside the long-break cycle, keeping the lifetime total. */
	resetSession(): void {
		logInfo('Resetting the cycle counter', { was: this.state.completedFocusSessions });
		this.commit({ completedFocusSessions: 0 });
	}

	/** Adopts a state loaded from the shared store (activation, window focus, poll). */
	adopt(state: TimerState, reason: string): void {
		logDebug('Adopting shared state', {
			reason,
			phase: state.phase,
			revision: state.revision,
			owner: state.ownerId ?? 'none',
		});
		this.state = state;
		this.stateChangeEmitter.fire(this.state);
	}

	/**
	 * Releases ownership on window shutdown, leaving the phase running: another open window claims
	 * it on its next tick. Pausing here instead would stop a session the user is still running in
	 * a different workspace window.
	 */
	releaseOwnership(): void {
		if (this.state.ownerId !== this.windowId || !RUNNING_PHASES.includes(this.state.phase)) {
			return;
		}
		logInfo('Releasing ownership of the running phase on shutdown', { phase: this.state.phase });
		this.commit({ ownerId: null }, { heartbeat: false });
	}

	private beginPhase(phase: TimerPhase, durationSeconds: number): void {
		this.commit({
			phase,
			endTimestamp: Date.now() + durationSeconds * 1000,
			frozenRemaining: null,
			phaseBeforePause: null,
			pendingNext: null,
			ownerId: this.windowId,
			phaseDurationSeconds: durationSeconds,
			phaseStartedAt: phase === TimerPhase.Focus ? Date.now() : null,
		});
		if (phase === TimerPhase.Focus) {
			void activateFocus(Math.ceil(durationSeconds / 60));
		} else {
			void deactivateFocus();
		}
	}

	/**
	 * Records the focus time worked since `phaseStartedAt` when `slodoro.fullFocusTrackingEnabled`
	 * is on, and returns true if it did. Every way out of a focus phase goes through here — Stop,
	 * Skip, Pause, manual focus off, starting a Pomodoro out of manual focus, and expiry — so all
	 * focus time lands in the statistics exactly once. The measurement is per *segment* (it restarts
	 * on resume), so a paused stretch is never counted and a resumed phase is not counted twice.
	 * With the setting off nothing is recorded here and only fully completed phases are kept, which
	 * is the historical behaviour.
	 */
	private recordFocusSegment(phase: TimerPhase, complete: boolean): boolean {
		if (!getConfig().fullFocusTrackingEnabled || !FOCUS_PHASES.includes(phase)) {
			return false;
		}
		const startedAt = this.state.phaseStartedAt;
		if (startedAt === null) {
			return false;
		}
		const seconds = (Date.now() - startedAt) / 1000;
		logDebug('Recording focus time (full tracking)', { phase, seconds, complete });
		recordCompletedPhase(phase, seconds, { complete });
		return true;
	}

	private claimOwnership(reason: string): void {
		if (this.state.ownerId === this.windowId) {
			return;
		}
		logInfo('Claiming ownership of the current phase', {
			reason,
			previousOwner: this.state.ownerId ?? 'none',
			phase: this.state.phase,
		});
		this.commit({ ownerId: this.windowId });
	}

	private commit(partial: Partial<TimerState>, options?: { heartbeat?: boolean }): void {
		const ownerId = partial.ownerId !== undefined ? partial.ownerId : this.state.ownerId;
		const owned = ownerId === this.windowId;
		this.state = {
			...this.state,
			...partial,
			ownerHeartbeat:
				owned && options?.heartbeat !== false ? Date.now() : this.state.ownerHeartbeat,
			revision: this.state.revision + 1,
		};
		if (owned) {
			this.lastHeartbeat = Date.now();
		}
		saveState(this.state);
		this.stateChangeEmitter.fire(this.state);
	}

	private tick(): void {
		this.pollSharedState();

		const running = RUNNING_PHASES.includes(this.state.phase);

		if (!running) {
			return;
		}

		// Self-healing takeover: the window that started this phase is gone (closed, crashed, or a
		// workspace window the user shut down), so nobody would otherwise advance the phase. The
		// claim is written to the shared state so the remaining windows settle on one owner.
		if (this.state.ownerId === null) {
			this.claimOwnership('the phase is running without an owner');
		} else if (this.isOwnerStale()) {
			this.claimOwnership('the previous owner stopped sending heartbeats');
		}

		// Publishing the heartbeat must not short-circuit the expiry check below, or a phase that
		// ends on the same tick would linger for another second.
		if (this.isOwner() && Date.now() - this.lastHeartbeat >= HEARTBEAT_MS) {
			this.commit({ ownerId: this.windowId });
			logTrace('Heartbeat', { phase: this.state.phase, remaining: remainingSeconds(this.state) });
		}

		if (this.state.endTimestamp !== null && this.state.endTimestamp - Date.now() <= 0) {
			if (!this.isOwner()) {
				// The owner is alive; it will publish the transition and we will pick it up.
				logTrace('Phase expired but another window owns it', { owner: this.state.ownerId });
				return;
			}
			this.completePhase('expired');
			return;
		}

		this.stateChangeEmitter.fire(this.state);
	}

	private pollSharedState(): void {
		const external = loadStateIfChanged();
		if (!external) {
			return;
		}
		if (external.revision <= this.state.revision && external.ownerId === this.state.ownerId) {
			logTrace('Ignoring an older shared state', {
				external: external.revision,
				local: this.state.revision,
			});
			return;
		}
		this.adopt(external, 'shared state changed');
	}

	/**
	 * Ends the running phase and *records the offer for the next one in the state* before showing
	 * any notification. The state machine never waits on the notification, so a dismissed or
	 * ignored prompt leaves the timer fully usable (the status bar shows what is on offer).
	 */
	private completePhase(reason: 'expired' | 'skipped'): void {
		const phase = this.state.phase;
		if (!RUNNING_PHASES.includes(phase)) {
			return;
		}

		const config = getConfig();
		let next: TimerPhase;
		const patch: Partial<TimerState> = {
			phase: TimerPhase.Awaiting,
			endTimestamp: null,
			frozenRemaining: null,
			phaseBeforePause: null,
			ownerId: this.windowId,
		};

		if (phase === TimerPhase.Focus) {
			const completedFocusSessions = this.state.completedFocusSessions + 1;
			patch.completedFocusSessions = completedFocusSessions;
			patch.totalCompletedFocusSessions = this.state.totalCompletedFocusSessions + 1;
			const isLongBreak =
				config.longBreakEnabled && completedFocusSessions % config.sessionsBeforeLongBreak === 0;
			next = isLongBreak ? TimerPhase.LongBreak : TimerPhase.ShortBreak;
		} else {
			// The long break closes the cycle, so the next focus is numbered 1/N again.
			if (phase === TimerPhase.LongBreak) {
				patch.completedFocusSessions = 0;
			}
			next = TimerPhase.Focus;
		}

		patch.pendingNext = next;
		patch.phaseDurationSeconds = null;
		patch.phaseStartedAt = null;
		// With full focus tracking on, a focus phase is measured by its elapsed segment(s) instead —
		// that is what makes a phase cut short by Skip, or one that was paused in between, count for
		// exactly the time actually worked. `recordFocusSegment` reports whether it took over.
		const trackedAsFocusSegment = this.recordFocusSegment(phase, reason === 'expired');
		// Otherwise statistics count finished intervals only: a phase ended early by Skip/Stop is
		// deliberately not recorded, so "hours worked" never includes time the user cut short.
		if (!trackedAsFocusSegment && reason === 'expired') {
			recordCompletedPhase(
				phase,
				this.state.phaseDurationSeconds ?? configuredSeconds(phase, config),
			);
		}
		// The label of the phase that just ended is taken from the state *before* the commit: a
		// finished long break already reset the cycle counter.
		const finishedLabel = describePhase(this.state, phase);
		logInfo('Phase complete', {
			phase: finishedLabel,
			reason,
			next,
			cycle: `${patch.completedFocusSessions ?? this.state.completedFocusSessions}/${config.sessionsBeforeLongBreak}`,
		});
		this.commit(patch);

		// A focus phase that ran to its end does **not** clear Slack: the status and the DND it set
		// carry an expiry equal to that end, so they lapse on their own. Clearing here used to race
		// the re-arm that "Later" issues (and could leave DND on with no status). Only an explicit
		// move away from focus clears: starting a break (`beginPhase`), Stop, Skip, manual focus off.
		// A focus phase cut short by Skip is such a move — its status/DND still run into the future.
		if (phase === TimerPhase.Focus && reason === 'skipped') {
			void deactivateFocus();
		}

		void this.offerNextPhase(finishedLabel, phase, next);
	}

	private async offerNextPhase(
		finishedLabel: string,
		finished: TimerPhase,
		next: TimerPhase,
	): Promise<void> {
		const epoch = this.decisionEpoch;
		const accepted = await promptNextPhase(finishedLabel, describePhase(this.state, next));

		if (epoch !== this.decisionEpoch) {
			logDebug('Prompt answer ignored: the user acted on the timer meanwhile', {
				answer: accepted ? 'start' : 'later',
			});
			return;
		}
		if (this.state.phase !== TimerPhase.Awaiting || this.state.pendingNext !== next) {
			logDebug('Prompt answer ignored: the pending phase changed', { phase: this.state.phase });
			return;
		}
		if (accepted === undefined) {
			logDebug('Prompt dismissed; the pending phase stays on offer', { pending: next });
			return;
		}

		if (accepted) {
			this.startPending();
			return;
		}
		// "Later" defers the offer, it does not decline it: the phase stays `Awaiting` so the break
		// that was just postponed is still what Start begins. Dropping to `Idle` here used to lose it
		// — Start then offered the *next focus session* and the break could not be taken at all.
		// "Skip it" (`skip()`) is the way to actually decline.
		logInfo('Next phase postponed; it stays on offer', { phase: phaseLabel(next) });
		// The user carries on working, so Slack keeps saying so. Nothing cleared the focus status
		// here — but it expired with the phase that just ended, so it is re-set open-ended. Only an
		// explicit "Later" does this: an ignored prompt never resolves, and re-activating for one
		// would strand the status until the user noticed.
		if (finished === TimerPhase.Focus) {
			void activateFocus(null);
		}
	}

	/** Logs a one-line summary of the state this window starts with. */
	logInitialState(): void {
		const state = this.state;
		logInfo('Timer initialised', {
			phase: state.phase,
			describe: describePhase(state),
			remaining: remainingSeconds(state),
			owner: state.ownerId ?? 'none',
			ownerAlive: state.ownerId !== null && !this.isOwnerStale(),
			cycleDone: state.completedFocusSessions,
			total: state.totalCompletedFocusSessions,
		});
		if (state.ownerId !== null && state.ownerId !== this.windowId && !this.isOwnerStale()) {
			logWarn('Another window owns the running phase; this window renders it read-only');
		}
	}
}
