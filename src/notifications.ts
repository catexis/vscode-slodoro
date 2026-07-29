import * as vscode from 'vscode';

export async function promptBreakStart(breakType: 'short' | 'long'): Promise<boolean> {
	const selection = await vscode.window.showInformationMessage(
		`Focus complete. Start ${breakType} break?`,
		'Yes',
		'No',
	);
	return selection === 'Yes';
}

export async function promptFocusStart(): Promise<boolean> {
	const selection = await vscode.window.showInformationMessage(
		'Break over. Start next focus?',
		'Yes',
		'No',
	);
	return selection === 'Yes';
}

export async function promptResumeSession(remaining: string): Promise<boolean> {
	const selection = await vscode.window.showInformationMessage(
		`Slodoro: unfinished session (${remaining} left). Resume?`,
		'Yes',
		'Discard',
	);
	return selection === 'Yes';
}
