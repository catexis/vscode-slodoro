import * as vscode from 'vscode';
import { TimerPhase, TimerState, COMMANDS } from './types';

interface QuickPickAction extends vscode.QuickPickItem {
	command: string;
}

const RUNNING_PHASES = [TimerPhase.Focus, TimerPhase.ShortBreak, TimerPhase.LongBreak];

function buildItems(state: TimerState): QuickPickAction[] {
	const items: QuickPickAction[] = [];

	if (state.phase === TimerPhase.Idle) {
		items.push({
			label: '$(play) Start',
			description: 'Begin a focus session',
			command: COMMANDS.START,
		});
	}

	if (state.phase === TimerPhase.Paused) {
		items.push({
			label: '$(play) Resume',
			description: 'Resume the paused session',
			command: COMMANDS.START,
		});
	}

	if (RUNNING_PHASES.includes(state.phase)) {
		items.push({
			label: '$(debug-pause) Pause',
			description: 'Pause the current phase',
			command: COMMANDS.PAUSE,
		});
	}

	if (state.phase !== TimerPhase.Idle) {
		items.push({
			label: '$(stop) Stop',
			description: 'Stop and return to idle',
			command: COMMANDS.STOP,
		});
	}

	if (RUNNING_PHASES.includes(state.phase)) {
		items.push({
			label: '$(chevron-right) Skip Phase',
			description: 'End the current phase early',
			command: COMMANDS.SKIP,
		});
	}

	if (state.phase === TimerPhase.Idle) {
		items.push({
			label: '$(flame) Manual Focus On',
			description: 'Enable manual focus without a timer',
			command: COMMANDS.MANUAL_FOCUS_ON,
		});
	}

	if (state.phase === TimerPhase.ManualFocus) {
		items.push({
			label: '$(circle-slash) Manual Focus Off',
			description: 'Disable manual focus',
			command: COMMANDS.MANUAL_FOCUS_OFF,
		});
	}

	if (!(state.phase === TimerPhase.Idle && state.completedFocusSessions === 0)) {
		items.push({
			label: '$(refresh) Reset Session Counter',
			description: 'Reset completed focus session count',
			command: COMMANDS.RESET_SESSION,
		});
	}

	items.push({
		label: '$(key) Set Slack Token',
		description: 'Configure the Slack user token',
		command: COMMANDS.SET_SLACK_TOKEN,
	});

	return items;
}

export async function showQuickPick(state: TimerState): Promise<void> {
	const selection = await vscode.window.showQuickPick(buildItems(state), {
		placeHolder: 'Slodoro: select an action',
	});

	if (selection) {
		await vscode.commands.executeCommand(selection.command);
	}
}
