import * as vscode from 'vscode';
import {
	COMMANDS,
	OWNER_STALE_MS,
	RUNNING_PHASES,
	TimerPhase,
	TimerState,
	phaseLabel,
} from './types';
import { initState, loadState, clearState } from './state';
import { initSlack, hasSlackToken, setToken } from './slack';
import { deactivateFocus } from './slackIntegration';
import { getConfig, onConfigChange } from './config';
import { PomodoroTimer, idleState } from './timer';
import { createStatusBarItem, updateStatusBar } from './statusBar';
import { showQuickPick } from './quickPick';
import { promptResumeSession } from './notifications';
import { createLogChannel, logDebug, logInfo } from './log';
import { describePhase, formatDuration, remainingSeconds } from './cycle';

let logChannel: vscode.LogOutputChannel;
let timer: PomodoroTimer;

export async function activate(context: vscode.ExtensionContext) {
	const windowId = vscode.env.sessionId;
	logChannel = createLogChannel(windowId);
	context.subscriptions.push(logChannel);
	logInfo('Activating Slodoro', {
		windowId,
		workspace: vscode.workspace.name ?? 'none',
		config: JSON.stringify(getConfig()),
	});

	initState(context);
	initSlack(context);

	const statusBarItem = createStatusBarItem();
	context.subscriptions.push(statusBarItem);

	const loadedState = loadState();
	timer = new PomodoroTimer(windowId, prepareInitialState(loadedState));
	context.subscriptions.push(timer);
	timer.logInitialState();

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
		timer.onDidChangeState((state) => updateStatusBar(statusBarItem, state)),
	);

	context.subscriptions.push(
		onConfigChange(() => {
			logInfo('Configuration changed; new values apply to the next phase', {
				config: JSON.stringify(getConfig()),
			});
			updateStatusBar(statusBarItem, timer.getState());
		}),
	);

	// Window focus is only a nudge to re-render; cross-window state is picked up by the timer's
	// own poll of the shared state file, so a background window stays correct too.
	context.subscriptions.push(
		vscode.window.onDidChangeWindowState((windowState) => {
			if (windowState.focused) {
				logDebug('Window focused', { phase: timer.getState().phase });
				updateStatusBar(statusBarItem, timer.getState());
			}
		}),
	);

	updateStatusBar(statusBarItem, timer.getState());

	const tokenExists = await hasSlackToken();
	logInfo('Slack token present', { present: tokenExists });
	if (!tokenExists) {
		void promptForSlackToken();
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
