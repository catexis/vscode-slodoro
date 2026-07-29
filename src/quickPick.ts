import * as vscode from 'vscode';
import { RUNNING_PHASES, TimerPhase, TimerState, COMMANDS } from './types';
import { describePhase, formatDuration, remainingSeconds } from './cycle';
import { getConfig } from './config';
import { logDebug } from './log';

interface QuickPickAction extends vscode.QuickPickItem {
	command: string;
}

function buildItems(state: TimerState): QuickPickAction[] {
	const items: QuickPickAction[] = [];

	if (state.phase === TimerPhase.Awaiting && state.pendingNext) {
		items.push({
			label: `$(play) Start ${describePhase(state, state.pendingNext).toLowerCase()}`,
			description: 'Begin the phase waiting to start',
			command: COMMANDS.START_PENDING,
		});
		items.push({
			label: '$(circle-slash) Skip it',
			description: 'Decline and return to idle',
			command: COMMANDS.SKIP,
		});
	}

	if (state.phase === TimerPhase.Idle) {
		items.push({
			label: '$(play) Start',
			description: `Begin ${describePhase(state, TimerPhase.Focus).toLowerCase()}`,
			command: COMMANDS.START,
		});
	}

	if (state.phase === TimerPhase.Paused) {
		items.push({
			label: '$(play) Resume',
			description: `${describePhase(state)} — ${formatDuration(remainingSeconds(state))} left`,
			command: COMMANDS.START,
		});
	}

	if (RUNNING_PHASES.includes(state.phase)) {
		items.push({
			label: '$(debug-pause) Pause',
			description: 'Pause the current phase',
			command: COMMANDS.PAUSE,
		});
		items.push({
			label: '$(chevron-right) Skip Phase',
			description: 'End the current phase early and move on',
			command: COMMANDS.SKIP,
		});
	}

	if (state.phase !== TimerPhase.Idle) {
		items.push({
			label: '$(stop) Stop',
			description: 'Stop this interval (the cycle counter is kept)',
			command: COMMANDS.STOP,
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

	if (state.completedFocusSessions > 0) {
		items.push({
			label: '$(refresh) Reset Cycle Counter',
			description: `Currently ${state.completedFocusSessions}/${getConfig().sessionsBeforeLongBreak} focus sessions done`,
			command: COMMANDS.RESET_SESSION,
		});
	}

	items.push(
		{
			label: '$(output) Show Log',
			description: 'Open the Slodoro output channel',
			command: COMMANDS.SHOW_LOG,
		},
		{
			label: '$(key) Set Slack Token',
			description: 'Configure the Slack user token',
			command: COMMANDS.SET_SLACK_TOKEN,
		},
	);

	return items;
}

export async function showQuickPick(state: TimerState): Promise<void> {
	const selection = await vscode.window.showQuickPick(buildItems(state), {
		placeHolder: `Slodoro — ${describePhase(state)}`,
	});

	if (selection) {
		logDebug('Menu action selected', { command: selection.command });
		await vscode.commands.executeCommand(selection.command);
	}
}
