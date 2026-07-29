import * as vscode from 'vscode';
import { COMMANDS, RUNNING_PHASES, TimerPhase, TimerState } from './types';
import { initState, loadState, clearState } from './state';
import { initSlack, hasSlackToken, setToken } from './slack';
import { deactivateFocus } from './slackIntegration';
import { onConfigChange } from './config';
import { PomodoroTimer } from './timer';
import { createStatusBarItem, updateStatusBar } from './statusBar';
import { showQuickPick } from './quickPick';
import { promptResumeSession } from './notifications';

let outputChannel: vscode.OutputChannel;
let timer: PomodoroTimer;

export async function activate(context: vscode.ExtensionContext) {
	// 1. OutputChannel
	outputChannel = vscode.window.createOutputChannel('Slodoro');
	context.subscriptions.push(outputChannel);

	initState(context);
	initSlack(context, outputChannel);

	// 3. Status bar item
	const statusBarItem = createStatusBarItem();
	context.subscriptions.push(statusBarItem);

	// 4. Slack token check
	const tokenExists = await hasSlackToken();
	if (!tokenExists) {
		void promptForSlackToken();
	}

	// 5. Load persisted TimerState. An unfinished session is frozen *before* the timer
	// is constructed, otherwise its interval would tick (and possibly fire a phase-complete
	// prompt on an already-expired endTimestamp) while the resume prompt is still open.
	const loadedState = loadState();
	// ManualFocus is open-ended: nothing to resume, it simply stays active.
	const hasUnfinishedSession =
		loadedState !== undefined &&
		loadedState.phase !== TimerPhase.Idle &&
		loadedState.phase !== TimerPhase.ManualFocus;
	timer = new PomodoroTimer(
		vscode.env.sessionId,
		hasUnfinishedSession ? freeze(loadedState) : loadedState,
	);

	// 6. Resume prompt for an unfinished session
	if (hasUnfinishedSession) {
		void handleUnfinishedSession(loadedState);
	}

	// 7. Register commands
	context.subscriptions.push(
		vscode.commands.registerCommand(COMMANDS.SHOW_MENU, () => showQuickPick(timer.getState())),
		vscode.commands.registerCommand(COMMANDS.START, () => timer.start()),
		vscode.commands.registerCommand(COMMANDS.PAUSE, () => timer.pause()),
		vscode.commands.registerCommand(COMMANDS.STOP, () => timer.stop()),
		vscode.commands.registerCommand(COMMANDS.SKIP, () => timer.skip()),
		vscode.commands.registerCommand(COMMANDS.MANUAL_FOCUS_ON, () => timer.manualFocusOn()),
		vscode.commands.registerCommand(COMMANDS.MANUAL_FOCUS_OFF, () => timer.manualFocusOff()),
		vscode.commands.registerCommand(COMMANDS.RESET_SESSION, () => timer.resetSession()),
		vscode.commands.registerCommand(COMMANDS.SET_SLACK_TOKEN, () => promptForSlackToken(true)),
		timer.onDidChangeState((state) => updateStatusBar(statusBarItem, state)),
	);

	// 8. React to configuration changes
	context.subscriptions.push(
		onConfigChange(() => {
			outputChannel.appendLine(
				'Slodoro configuration changed; new values apply to the next phase.',
			);
		}),
	);

	// 9. Sync between windows on focus
	context.subscriptions.push(
		vscode.window.onDidChangeWindowState((windowState) => {
			if (!windowState.focused) {
				return;
			}
			const freshState = loadState();
			if (freshState) {
				timer.syncFromExternal(freshState);
			}
		}),
	);

	// 10. Initial status bar render
	updateStatusBar(statusBarItem, timer.getState());

	outputChannel.appendLine('Slodoro is now active.');
}

function remainingSecondsOf(state: TimerState): number {
	if (state.phase === TimerPhase.Paused) {
		return Math.max(0, state.frozenRemaining ?? 0);
	}
	if (state.endTimestamp === null) {
		return 0;
	}
	return Math.max(0, Math.round((state.endTimestamp - Date.now()) / 1000));
}

/**
 * Converts a running phase into an equivalent `Paused` state so no interval runs
 * until the user decides whether to resume.
 */
function freeze(state: TimerState): TimerState {
	if (state.phase === TimerPhase.Paused) {
		return state;
	}
	return {
		...state,
		phase: TimerPhase.Paused,
		phaseBeforePause: state.phase,
		endTimestamp: null,
		frozenRemaining: remainingSecondsOf(state),
	};
}

function idleAfterDiscard(state: TimerState): TimerState {
	return {
		phase: TimerPhase.Idle,
		endTimestamp: null,
		frozenRemaining: null,
		completedFocusSessions: 0,
		totalCompletedFocusSessions: state.totalCompletedFocusSessions ?? 0,
		phaseBeforePause: null,
	};
}

async function handleUnfinishedSession(state: TimerState): Promise<void> {
	const remainingSeconds = remainingSecondsOf(state);

	// The phase already expired while VS Code was closed — there is nothing left to
	// resume, so drop straight to Idle instead of resuming a 00:00 timer that would
	// immediately fire a phase-complete prompt.
	if (remainingSeconds === 0) {
		await discardSession(state);
		outputChannel.appendLine('Discarded an expired Slodoro session from the previous run.');
		return;
	}

	const minutes = Math.floor(remainingSeconds / 60);
	const seconds = remainingSeconds % 60;
	const formatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

	if (await promptResumeSession(formatted)) {
		timer.start();
		return;
	}

	await discardSession(state);
}

async function discardSession(state: TimerState): Promise<void> {
	await clearState();
	timer.syncFromExternal(idleAfterDiscard(state));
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
		if (outputChannel) {
			outputChannel.appendLine('Slack token saved.');
		}
		vscode.window.showInformationMessage('Slodoro: Slack token configured successfully.');
	}
}

export function deactivate() {
	if (!timer) {
		return;
	}

	if (RUNNING_PHASES.includes(timer.getState().phase)) {
		// Слак-статус и DND намеренно не снимаются — сессия только ставится на паузу.
		timer.pauseOnShutdown();
	}
}
