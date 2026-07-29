import { getConfig } from './config';
import { getToken, setSlackStatus, clearSlackStatus, setSlackDnd, endSlackDnd } from './slack';
import { logDebug } from './log';

export async function activateFocus(durationMinutes: number | null): Promise<void> {
	const token = await getToken();
	if (!token) {
		logDebug('Slack focus not activated: no token stored');
		return;
	}

	const config = getConfig();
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

export async function deactivateFocus(): Promise<void> {
	const token = await getToken();
	if (!token) {
		return;
	}

	logDebug('Clearing Slack focus status and DND');

	await Promise.allSettled([clearSlackStatus(token), endSlackDnd(token)]);
}
