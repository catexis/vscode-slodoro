import * as vscode from 'vscode';
import { logDebug } from './log';

/**
 * Offers the next phase. Resolves to `undefined` when the notification was dismissed or auto-hidden
 * without an answer — the caller keeps the offer pending instead of treating silence as "no".
 */
export async function promptNextPhase(
	finishedLabel: string,
	nextLabel: string,
): Promise<boolean | undefined> {
	logDebug('Prompting for the next phase', { finished: finishedLabel, next: nextLabel });
	const selection = await vscode.window.showInformationMessage(
		`Slodoro: ${finishedLabel} complete. Start ${nextLabel.toLowerCase()}?`,
		'Start',
		'Later',
	);

	if (selection === undefined) {
		return undefined;
	}
	return selection === 'Start';
}

export async function promptResumeSession(phase: string, remaining: string): Promise<boolean> {
	const selection = await vscode.window.showInformationMessage(
		`Slodoro: unfinished ${phase} (${remaining} left). Resume?`,
		'Resume',
		'Discard',
	);
	return selection === 'Resume';
}
