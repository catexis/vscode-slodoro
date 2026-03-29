import * as vscode from 'vscode';
import { TimerState, GLOBAL_STATE_TIMER_KEY } from './types';

let extensionContext: vscode.ExtensionContext;

export function initState(context: vscode.ExtensionContext): void {
	extensionContext = context;
	extensionContext.globalState.setKeysForSync([GLOBAL_STATE_TIMER_KEY]);
}

export function saveState(state: TimerState): Thenable<void> {
	return Promise.resolve(extensionContext.globalState.update(GLOBAL_STATE_TIMER_KEY, state));
}

export function loadState(): TimerState | undefined {
	return extensionContext.globalState.get<TimerState>(GLOBAL_STATE_TIMER_KEY);
}

export function clearState(): Thenable<void> {
	return Promise.resolve(extensionContext.globalState.update(GLOBAL_STATE_TIMER_KEY, undefined));
}
