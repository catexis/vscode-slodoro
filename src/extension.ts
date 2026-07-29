import * as vscode from 'vscode';
import { COMMANDS, TimerPhase, TimerState } from './types';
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

	// 5. Load persisted TimerState
	const loadedState = loadState();
	timer = new PomodoroTimer(loadedState);

	// 6. Resume prompt for an unfinished session
	if (loadedState && loadedState.phase !== TimerPhase.Idle) {
		await handleUnfinishedSession(loadedState);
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
			outputChannel.appendLine('Slodoro configuration changed; new values apply to the next phase.');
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

async function handleUnfinishedSession(state: TimerState): Promise<void> {
	const remainingSeconds =
		state.phase === TimerPhase.Paused
			? (state.frozenRemaining ?? 0)
			: state.endTimestamp !== null
				? Math.max(0, Math.round((state.endTimestamp - Date.now()) / 1000))
				: 0;

	const minutes = Math.floor(remainingSeconds / 60);
	const seconds = remainingSeconds % 60;
	const formatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

	const shouldResume = await promptResumeSession(formatted);

	if (shouldResume) {
		if (state.phase !== TimerPhase.Paused) {
			timer.pause();
		}
		timer.start();
		return;
	}

	await clearState();
	timer.syncFromExternal({
		phase: TimerPhase.Idle,
		endTimestamp: null,
		frozenRemaining: null,
		completedFocusSessions: 0,
		totalCompletedFocusSessions: state.totalCompletedFocusSessions ?? 0,
		phaseBeforePause: null,
	});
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
	});

	if (token) {
		await setToken(token);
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

	const phase = timer.getState().phase;
	if (phase === TimerPhase.Focus || phase === TimerPhase.ShortBreak || phase === TimerPhase.LongBreak) {
		// Слак-статус и DND намеренно не снимаются — сессия только ставится на паузу.
		timer.pause();
	}
}
