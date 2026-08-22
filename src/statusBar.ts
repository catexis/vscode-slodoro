import * as vscode from 'vscode';
import { TimerPhase, TimerState, COMMANDS, phaseLabel } from './types';
import {
	cyclePosition,
	cycleProgress,
	describePhase,
	formatDuration,
	remainingSeconds,
} from './cycle';

export function createStatusBarItem(): vscode.StatusBarItem {
	// Left, not right: the item describes the whole session (the timer is shared by every window),
	// not the active file, which is what the right-hand group is for. The explicit id and name are
	// what the status bar's own visibility menu and screen readers show instead of the extension id.
	const item = vscode.window.createStatusBarItem(
		'slodoro.timer',
		vscode.StatusBarAlignment.Left,
		100,
	);
	item.name = 'Slodoro Timer';
	item.command = COMMANDS.SHOW_MENU;
	return item;
}

/** `2/4` — where the current phase sits in the long-break cycle, or an empty string. */
function positionSuffix(state: TimerState): string {
	const position = cyclePosition(state);
	return position ? ` ${position.index}/${position.total}` : '';
}

/**
 * What a screen reader announces instead of the icon-and-digits text (`$(flame) 12:34 2/4`), which
 * reads as noise.
 */
function accessibilityLabel(state: TimerState): string {
	if (state.phase === TimerPhase.Awaiting && state.pendingNext) {
		return `${phaseLabel(state.pendingNext)} is ready to start`;
	}
	if (state.phase === TimerPhase.Idle || state.phase === TimerPhase.ManualFocus) {
		return describePhase(state);
	}
	return `${describePhase(state)}, ${formatDuration(remainingSeconds(state))} left`;
}

function buildTooltip(state: TimerState): vscode.MarkdownString {
	const progress = cycleProgress(state);
	const lines = [`**Slodoro — ${describePhase(state)}**`, ''];

	if (state.phase === TimerPhase.Awaiting && state.pendingNext) {
		lines.push(`Waiting to start: ${describePhase(state, state.pendingNext)}`);
	} else if (state.phase !== TimerPhase.Idle && state.phase !== TimerPhase.ManualFocus) {
		lines.push(`Remaining: ${formatDuration(remainingSeconds(state))}`);
	}

	lines.push(
		`Focus sessions in this cycle: ${progress.done}/${progress.total}`,
		`Completed in total: ${state.totalCompletedFocusSessions}`,
		'',
		'_Click to open the Slodoro menu._',
	);

	const tooltip = new vscode.MarkdownString(lines.join('\n\n'));
	tooltip.isTrusted = true;
	return tooltip;
}

export function updateStatusBar(item: vscode.StatusBarItem, state: TimerState): void {
	let text = item.text;

	switch (state.phase) {
		case TimerPhase.Idle: {
			const progress = cycleProgress(state);
			text =
				progress.done > 0
					? `$(clock) Slodoro ${progress.done}/${progress.total}`
					: '$(clock) Slodoro';
			break;
		}
		case TimerPhase.Focus:
			text = `$(flame) ${formatDuration(remainingSeconds(state))}${positionSuffix(state)}`;
			break;
		case TimerPhase.ShortBreak:
		case TimerPhase.LongBreak:
			text = `$(coffee) ${formatDuration(remainingSeconds(state))}${positionSuffix(state)}`;
			break;
		case TimerPhase.ManualFocus:
			text = '$(flame) Manual';
			break;
		case TimerPhase.Paused:
			text = `$(debug-pause) ${formatDuration(remainingSeconds(state))}${positionSuffix(state)}`;
			break;
		case TimerPhase.Awaiting:
			// The pending phase is shown here (not only in a notification) so an ignored or
			// auto-hidden notification still leaves an obvious way to continue.
			text = `$(bell) ${phaseLabel(state.pendingNext ?? TimerPhase.Focus)}?${positionSuffix(state)}`;
			break;
	}

	// Called once a second: writing the same value back would still cost a round-trip to the
	// workbench, so an unchanged countdown is left alone.
	if (item.text !== text) {
		item.text = text;
		item.tooltip = buildTooltip(state);
		item.accessibilityInformation = { label: `Slodoro: ${accessibilityLabel(state)}` };
	}

	item.show();
}
