import { execFile } from 'node:child_process';
import * as vscode from 'vscode';
import { disablePhaseNotifications, getConfig } from './config';
import { logDebug, logInfo, logWarn } from './log';

/** The "don't show again" action every notification with actions is expected to offer. */
const DISABLE_ACTION = "Don't show again";

/**
 * Offers the next phase. Resolves to `undefined` when the notification was dismissed or auto-hidden
 * without an answer — the caller keeps the offer pending instead of treating silence as "no".
 */
export async function promptNextPhase(
	finishedLabel: string,
	nextLabel: string,
): Promise<boolean | undefined> {
	logDebug('Prompting for the next phase', { finished: finishedLabel, next: nextLabel });
	const message = `${finishedLabel} complete. Start ${nextLabel.toLowerCase()}?`;
	// The OS notification only informs: a desktop toast cannot carry the Start/Later buttons, so the
	// answer is still given in the editor notification (or via the status bar / menu).
	notifyOperatingSystem(message);

	// Opted out of the editor notification: the offer is left pending, exactly like a dismissed
	// prompt, so the status bar and the panel still let the user continue the session.
	if (!getConfig().phaseNotificationsEnabled) {
		logDebug('Editor notification suppressed by slodoro.phaseNotificationsEnabled');
		return undefined;
	}

	const selection = await vscode.window.showInformationMessage(
		`Slodoro: ${message}`,
		'Start',
		'Later',
		DISABLE_ACTION,
	);

	if (selection === DISABLE_ACTION) {
		logInfo('Phase notifications turned off from the notification itself');
		await disablePhaseNotifications();
		return undefined;
	}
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

/**
 * Shows a desktop (rather than editor) notification. VS Code has no API for this, so it is done by
 * shelling out to the platform's notification tool — currently only `notify-send` on Linux; on
 * other platforms the setting is simply inert (documented in its description).
 */
export function notifyOperatingSystem(message: string): void {
	if (!getConfig().osNotificationsEnabled || process.platform !== 'linux') {
		return;
	}

	execFile(
		'notify-send',
		['--app-name=Slodoro', '--icon=appointment-soon', 'Slodoro', message],
		(error) => {
			if (error) {
				// A missing `notify-send` must not be louder than the notification itself, so this is
				// only logged (like Slack failures) rather than surfaced.
				logWarn('Failed to show an OS notification', { error: String(error) });
				return;
			}
			logDebug('OS notification shown', { message });
		},
	);
}
