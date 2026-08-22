import * as vscode from 'vscode';
import {
	COMMANDS,
	OWNER_STALE_MS,
	PHASE_CONTEXT_KEY,
	RUNNING_PHASES,
	SLACK_ENABLED_CONTEXT_KEY,
	TimerPhase,
	TimerState,
	phaseLabel,
} from './types';
import { initState, loadState, clearState } from './state';
import { initHistory } from './history';
import { describeSummary, summarizeToday, summarizeWeek } from './stats';
import { initSlack, hasSlackToken, setToken } from './slack';
import { deactivateFocus } from './slackIntegration';
import { getConfig, initConfig, onConfigChange } from './config';
import { PomodoroTimer, idleState } from './timer';
import { createStatusBarItem, updateStatusBar } from './statusBar';
import { createSidebar, updateSidebar } from './sidebar';
import { showQuickPick } from './quickPick';
import { promptResumeSession } from './notifications';
import { createLogChannel, logDebug, logInfo } from './log';
import { describePhase, formatDuration, remainingSeconds } from './cycle';

let logChannel: vscode.LogOutputChannel;
let timer: PomodoroTimer;
/** Previous value of `slodoro.slackEnabled`, to detect the moment the integration is switched off. */
let slackWasEnabled = true;

export async function activate(context: vscode.ExtensionContext) {
	const windowId = vscode.env.sessionId;
	logChannel = createLogChannel(windowId);
	context.subscriptions.push(logChannel);
	logInfo('Activating Slodoro', {
		windowId,
		workspace: vscode.workspace.name ?? 'none',
		config: JSON.stringify(getConfig()),
	});

	initConfig(context);
	initState(context);
	initHistory(context);
	initSlack(context);
	slackWasEnabled = getConfig().slackEnabled;

	const statusBarItem = createStatusBarItem();
	context.subscriptions.push(statusBarItem);

	const loadedState = loadState();
	timer = new PomodoroTimer(windowId, prepareInitialState(loadedState));
	context.subscriptions.push(timer);
	timer.logInitialState();

	const { provider, view, visibilityListener } = createSidebar(timer.getState());
	context.subscriptions.push(view, provider, visibilityListener);

	// Single render path for both surfaces, plus the context keys the view's toolbar buttons and
	// the Command Palette entries are gated by — so a phase change can never leave one behind.
	// `render` runs once a second, while the context keys only change on a phase change or a
	// settings change; each `setContext` is a command round-trip, so the last values are kept and
	// only a real change is published.
	let publishedPhase: TimerPhase | undefined;
	let publishedSlackEnabled: boolean | undefined;
	const render = (state: TimerState) => {
		updateStatusBar(statusBarItem, state);
		updateSidebar(provider, view, state);

		if (publishedPhase !== state.phase) {
			publishedPhase = state.phase;
			void vscode.commands.executeCommand('setContext', PHASE_CONTEXT_KEY, state.phase);
		}
		const slackEnabled = getConfig().slackEnabled;
		if (publishedSlackEnabled !== slackEnabled) {
			publishedSlackEnabled = slackEnabled;
			void vscode.commands.executeCommand('setContext', SLACK_ENABLED_CONTEXT_KEY, slackEnabled);
		}
	};

	context.subscriptions.push(
		vscode.commands.registerCommand(COMMANDS.SHOW_MENU, () => {
			logDebug('Command: showMenu');
			return showQuickPick(timer.getState());
		}),
		vscode.commands.registerCommand(COMMANDS.START, () => {
			logDebug('Command: start');
			timer.start();
		}),
		vscode.commands.registerCommand(COMMANDS.START_PENDING, () => {
			logDebug('Command: startPending');
			timer.startPending();
		}),
		vscode.commands.registerCommand(COMMANDS.PAUSE, () => {
			logDebug('Command: pause');
			timer.pause();
		}),
		vscode.commands.registerCommand(COMMANDS.STOP, () => {
			logDebug('Command: stop');
			timer.stop();
		}),
		vscode.commands.registerCommand(COMMANDS.SKIP, () => {
			logDebug('Command: skip');
			timer.skip();
		}),
		vscode.commands.registerCommand(COMMANDS.MANUAL_FOCUS_ON, () => {
			logDebug('Command: manualFocusOn');
			timer.manualFocusOn();
		}),
		vscode.commands.registerCommand(COMMANDS.MANUAL_FOCUS_OFF, () => {
			logDebug('Command: manualFocusOff');
			timer.manualFocusOff();
		}),
		vscode.commands.registerCommand(COMMANDS.RESET_SESSION, () => {
			logDebug('Command: resetSession');
			timer.resetSession();
		}),
		vscode.commands.registerCommand(COMMANDS.SET_SLACK_TOKEN, () => promptForSlackToken(true)),
		vscode.commands.registerCommand(COMMANDS.SHOW_LOG, () => logChannel.show(true)),
		vscode.commands.registerCommand(COMMANDS.SHOW_DAY_STATS, () => showStats('day')),
		vscode.commands.registerCommand(COMMANDS.SHOW_WEEK_STATS, () => showStats('week')),
		vscode.commands.registerCommand(COMMANDS.OPEN_SETTINGS, () =>
			vscode.commands.executeCommand('workbench.action.openSettings', 'slodoro'),
		),
		vscode.commands.registerCommand(COMMANDS.REFRESH_VIEW, () => render(timer.getState())),
		timer.onDidChangeState((state) => render(state)),
	);

	context.subscriptions.push(
		onConfigChange(() => {
			const config = getConfig();
			logInfo('Configuration changed; new values apply to the next phase', {
				config: JSON.stringify(config),
			});
			// Turning the integration off must not leave behind the status and DND this extension
			// set: they are cleared once, before any further Slack call is suppressed.
			if (slackWasEnabled && !config.slackEnabled) {
				logInfo('Slack integration disabled; clearing the status and DND once');
				void deactivateFocus({ force: true });
			}
			slackWasEnabled = config.slackEnabled;
			render(timer.getState());
		}),
	);

	// Window focus is only a nudge to re-render; cross-window state is picked up by the timer's
	// own poll of the shared state file, so a background window stays correct too.
	context.subscriptions.push(
		vscode.window.onDidChangeWindowState((windowState) => {
			if (windowState.focused) {
				logDebug('Window focused', { phase: timer.getState().phase });
				render(timer.getState());
			}
		}),
	);

	render(timer.getState());

	if (getConfig().slackEnabled) {
		const tokenExists = await hasSlackToken();
		logInfo('Slack token present', { present: tokenExists });
		if (!tokenExists) {
			void promptForSlackToken();
		}
	} else {
		logInfo('Slack integration is disabled in the settings');
	}

	// Asked after the timer exists so the state file already reflects this window.
	if (loadedState && needsResumePrompt(loadedState)) {
		void handleUnfinishedSession(loadedState);
	}

	logInfo('Slodoro is now active');
}

/**
 * A running phase whose owner window is gone survived a VS Code restart. It is frozen into
 * `Paused` before the timer starts ticking, otherwise the countdown would run (and possibly fire
 * a phase transition) while the resume prompt is still on screen.
 */
function prepareInitialState(state: TimerState | undefined): TimerState | undefined {
	if (!state) {
		return undefined;
	}
	if (!needsResumePrompt(state)) {
		logDebug('Adopting the stored state as-is', {
			phase: state.phase,
			owner: state.ownerId ?? 'none',
		});
		return state;
	}

	logInfo('Freezing an unfinished session until the user decides', { phase: state.phase });
	return {
		...state,
		phase: TimerPhase.Paused,
		phaseBeforePause: state.phase,
		endTimestamp: null,
		frozenRemaining: remainingSeconds(state),
		// The segment this state was written in ended when the window died; time from it is not
		// counted (the machine may have been off for days), and resuming starts a fresh one.
		phaseStartedAt: null,
	};
}

/**
 * True when a running phase was left behind by a window that is no longer alive. If another
 * window is still ticking it (fresh heartbeat), this window silently joins as a follower instead
 * of asking — switching workspaces must not interrupt a running session.
 */
function needsResumePrompt(state: TimerState): boolean {
	if (!RUNNING_PHASES.includes(state.phase)) {
		return false;
	}
	const ownerAlive = state.ownerId !== null && Date.now() - state.ownerHeartbeat <= OWNER_STALE_MS;
	return !ownerAlive;
}

async function handleUnfinishedSession(state: TimerState): Promise<void> {
	const remaining = remainingSeconds(state);
	const label = describePhase(state, state.phase);

	// The phase already expired while VS Code was closed — there is nothing left to resume.
	if (remaining === 0) {
		logInfo('Discarding an expired session from the previous run', { phase: state.phase });
		discardSession(state);
		return;
	}

	if (await promptResumeSession(label.toLowerCase(), formatDuration(remaining))) {
		logInfo('User resumed the previous session', { phase: state.phase, remaining });
		timer.start();
		return;
	}

	logInfo('User discarded the previous session', { phase: state.phase });
	discardSession(state);
}

/** Returns to idle, keeping the counters so the long-break cycle is not silently lost. */
function discardSession(state: TimerState): void {
	clearState();
	timer.adopt(
		{
			...idleState(),
			completedFocusSessions: state.completedFocusSessions,
			totalCompletedFocusSessions: state.totalCompletedFocusSessions,
			revision: state.revision + 1,
		},
		'session discarded',
	);
	void deactivateFocus();
}

/**
 * Shows the statistics for a calendar period. By default only fully completed phases are counted
 * (see `history.ts`), so the numbers never include an interval the user cut short;
 * `slodoro.fullFocusTrackingEnabled` adds all focus time on top of that.
 */
function showStats(period: 'day' | 'week'): void {
	const config = getConfig();
	const enabled = period === 'day' ? config.dailyStatsEnabled : config.weeklyStatsEnabled;
	if (!enabled) {
		logInfo('Statistics requested while disabled in the settings', { period });
		vscode.window.showInformationMessage(
			`Slodoro: ${period === 'day' ? 'daily' : 'weekly'} statistics are disabled in the settings.`,
		);
		return;
	}

	const summary = period === 'day' ? summarizeToday() : summarizeWeek();
	const label = period === 'day' ? 'today' : 'this week';
	logInfo('Showing statistics', { period, ...summary });
	vscode.window.showInformationMessage(`Slodoro — ${label}: ${describeSummary(summary)}`);
}

async function promptForSlackToken(forcePrompt: boolean = false): Promise<void> {
	if (!forcePrompt) {
		const selection = await vscode.window.showInformationMessage(
			'Slodoro: Slack token is missing. Add it to enable status and DND sync.',
			'Add Token',
			'Skip',
		);

		if (selection !== 'Add Token') {
			logInfo('Slack token prompt skipped by the user');
			return;
		}
	}

	const token = await vscode.window.showInputBox({
		prompt: 'Enter your Slack User Token (starts with xoxp-)',
		password: true,
		ignoreFocusOut: true,
		// Pasted tokens routinely carry surrounding whitespace, which Slack rejects with
		// `invalid_auth` — trim before validating so the hint is only shown for real typos.
		validateInput: (value) =>
			value.trim().startsWith('xoxp-')
				? undefined
				: 'A Slack user token starts with "xoxp-" (bot tokens "xoxb-" cannot set a user status).',
	});

	if (token) {
		await setToken(token.trim());
		logInfo('Slack token saved');
		vscode.window.showInformationMessage('Slodoro: Slack token configured successfully.');
	}
}

export function deactivate() {
	if (!timer) {
		return;
	}
	const state = timer.getState();
	logInfo('Deactivating Slodoro', { phase: phaseLabel(state.phase) });
	// Ownership is released rather than the session paused: another workspace window may still be
	// running this phase, and if none is, the next startup offers to resume it.
	timer.releaseOwnership();
	timer.dispose();
}
