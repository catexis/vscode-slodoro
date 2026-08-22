import { getConfig } from './config';
import { getToken, setSlackStatus, clearSlackStatus, setSlackDnd, endSlackDnd } from './slack';
import { logDebug } from './log';

/**
 * Slack calls are serialized through this queue, and every intent is numbered. Nothing in the
 * timer awaits these calls (a Slack outage must never block a phase transition), so two intents
 * could otherwise overlap: ending a focus phase and starting a manual one within the same second
 * used to let the *clear* land after the *set*, leaving DND on with no status — exactly the bug
 * this queue prevents. A superseded intent is dropped instead of executed.
 */
let queue: Promise<void> = Promise.resolve();
let latestIntent = 0;

function enqueue(name: string, task: () => Promise<void>): Promise<void> {
	const intent = ++latestIntent;
	queue = queue.then(async () => {
		if (intent !== latestIntent) {
			logDebug('Slack intent superseded before it ran', { intent: name });
			return;
		}
		await task();
	});
	return queue;
}

export function activateFocus(): Promise<void> {
	return enqueue('activateFocus', () => runActivateFocus());
}

/**
 * Clears the focus status and DND. `force` is used when the integration is being *switched off*:
 * the disabled check must not prevent the one call that removes a status the extension itself set,
 * otherwise the user would be left focused in Slack forever.
 */
export function deactivateFocus(options?: { force?: boolean }): Promise<void> {
	return enqueue('deactivateFocus', () => runDeactivateFocus(options));
}

/**
 * Focus in Slack is deliberately **open-ended**: no status expiration, DND set to Slack's maximum.
 * Letting them expire with the phase meant a focus session that simply ran out cleared the status
 * (and left the DND snooze standing, which Slack does not end as punctually), so the two surfaces
 * disagreed the moment a Pomodoro finished. The rule now is that only an explicit move away from
 * focus removes them — a break actually starting, Stop, Skip, manual focus off, or the integration
 * being switched off — so the status stays exactly as long as the user keeps working.
 */
async function runActivateFocus(): Promise<void> {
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

	const expiration = 0; // No expiration: the status is removed by an explicit transition only.
	const dndMinutes = 1440; // Max Slack DND duration (24 * 60)

	logDebug('Activating Slack focus', { dndMinutes, text, emoji });
	await Promise.allSettled([
		setSlackStatus(token, text, emoji, expiration),
		setSlackDnd(token, dndMinutes),
	]);
}

async function runDeactivateFocus(options?: { force?: boolean }): Promise<void> {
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
