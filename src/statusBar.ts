import * as vscode from 'vscode';
import { TimerPhase, TimerState, COMMANDS, phaseLabel } from './types';
import { cyclePosition, describePhase, formatDuration, remainingSeconds } from './cycle';
import { getConfig } from './config';

export function createStatusBarItem(): vscode.StatusBarItem {
	const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
	item.command = COMMANDS.SHOW_MENU;
	return item;
}

/** `2/4` — where the current phase sits in the long-break cycle, or an empty string. */
function positionSuffix(state: TimerState): string {
	const position = cyclePosition(state);
	return position ? ` ${position.index}/${position.total}` : '';
}

function buildTooltip(state: TimerState): vscode.MarkdownString {
	const config = getConfig();
	const lines = [`**Slodoro — ${describePhase(state)}**`, ''];

	if (state.phase === TimerPhase.Awaiting && state.pendingNext) {
		lines.push(`Waiting to start: ${describePhase(state, state.pendingNext)}`);
	} else if (state.phase !== TimerPhase.Idle && state.phase !== TimerPhase.ManualFocus) {
		lines.push(`Remaining: ${formatDuration(remainingSeconds(state))}`);
	}

	lines.push(
		`Focus sessions in this cycle: ${state.completedFocusSessions}/${config.sessionsBeforeLongBreak}`,
		`Completed in total: ${state.totalCompletedFocusSessions}`,
		'',
		'_Click to open the Slodoro menu._',
	);

	const tooltip = new vscode.MarkdownString(lines.join('\n\n'));
	tooltip.isTrusted = true;
	return tooltip;
}

export function updateStatusBar(item: vscode.StatusBarItem, state: TimerState): void {
	switch (state.phase) {
		case TimerPhase.Idle:
			item.text =
				state.completedFocusSessions > 0
					? `$(clock) Slodoro ${state.completedFocusSessions}/${getConfig().sessionsBeforeLongBreak}`
					: '$(clock) Slodoro';
			break;
		case TimerPhase.Focus:
			item.text = `$(flame) ${formatDuration(remainingSeconds(state))}${positionSuffix(state)}`;
			break;
		case TimerPhase.ShortBreak:
		case TimerPhase.LongBreak:
			item.text = `$(coffee) ${formatDuration(remainingSeconds(state))}${positionSuffix(state)}`;
			break;
		case TimerPhase.ManualFocus:
			item.text = '$(flame) Manual';
			break;
		case TimerPhase.Paused:
			item.text = `$(debug-pause) ${formatDuration(remainingSeconds(state))}${positionSuffix(state)}`;
			break;
		case TimerPhase.Awaiting:
			// The pending phase is shown here (not only in a notification) so an ignored or
			// auto-hidden notification still leaves an obvious way to continue.
			item.text = `$(bell) ${phaseLabel(state.pendingNext ?? TimerPhase.Focus)}?${positionSuffix(state)}`;
			break;
	}

	item.tooltip = buildTooltip(state);
	item.show();
}
