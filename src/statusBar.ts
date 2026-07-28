import * as vscode from 'vscode';
import { TimerPhase, TimerState, COMMANDS } from './types';

function formatRemaining(state: TimerState): string {
	const seconds =
		state.phase === TimerPhase.Paused
			? (state.frozenRemaining ?? 0)
			: state.endTimestamp !== null
				? Math.max(0, Math.round((state.endTimestamp - Date.now()) / 1000))
				: 0;

	const minutes = Math.floor(seconds / 60);
	const secs = seconds % 60;
	return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function createStatusBarItem(): vscode.StatusBarItem {
	const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
	item.command = COMMANDS.SHOW_MENU;
	return item;
}

export function updateStatusBar(item: vscode.StatusBarItem, state: TimerState): void {
	switch (state.phase) {
		case TimerPhase.Idle:
			item.text = '$(clock) Slodoro';
			item.tooltip = 'Click to open menu';
			break;
		case TimerPhase.Focus:
			item.text = `$(flame) ${formatRemaining(state)}`;
			item.tooltip = 'Focus — click to manage';
			break;
		case TimerPhase.ShortBreak:
		case TimerPhase.LongBreak:
			item.text = `$(coffee) ${formatRemaining(state)}`;
			item.tooltip = 'Break — click to manage';
			break;
		case TimerPhase.ManualFocus:
			item.text = '$(flame) Manual';
			item.tooltip = 'Manual focus — click to manage';
			break;
		case TimerPhase.Paused:
			item.text = `$(debug-pause) ${formatRemaining(state)}`;
			item.tooltip = 'Paused — click to resume';
			break;
	}

	item.show();
}
