import { getConfig } from './config';
import { getToken, setSlackStatus, clearSlackStatus, setSlackDnd, endSlackDnd } from './slack';
import { logDebug } from './log';

export async function activateFocus(durationMinutes: number | null): Promise<void> {
	const config = getConfig();
	if (!config.slackEnabled) {
		logDebug('Slack focus not activated: the integration is disabled in the settings');
		return;
	}

	const token = await getToken();
	if (!token) {
		logDebug('Slack focus not activated: no token stored');
		return;
	}

	const text = config.slackStatusText;
	const emoji = config.slackStatusEmoji;

	let expiration = 0;
	let dndMinutes = 1440; // Max Slack DND duration (24 * 60)

	if (durationMinutes !== null) {
		expiration = Math.floor(Date.now() / 1000) + durationMinutes * 60;
		dndMinutes = durationMinutes;
	}

	logDebug('Activating Slack focus', { durationMinutes, dndMinutes, text, emoji });
	await Promise.allSettled([
		setSlackStatus(token, text, emoji, expiration),
		setSlackDnd(token, dndMinutes),
	]);
}

/**
 * Clears the focus status and DND. `force` is used when the integration is being *switched off*:
 * the disabled check must not prevent the one call that removes a status the extension itself set,
 * otherwise the user would be left focused in Slack forever.
 */
export async function deactivateFocus(options?: { force?: boolean }): Promise<void> {
	if (!getConfig().slackEnabled && !options?.force) {
		return;
	}

	const token = await getToken();
	if (!token) {
		return;
	}

	logDebug('Clearing Slack focus status and DND', { force: options?.force === true });

	await Promise.allSettled([clearSlackStatus(token), endSlackDnd(token)]);
}
