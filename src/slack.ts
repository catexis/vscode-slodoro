import * as vscode from 'vscode';
import { COMMANDS, SECRET_STORAGE_SLACK_TOKEN_KEY } from './types';
import { logDebug, logError as logToChannel } from './log';

let secretStorage: vscode.SecretStorage;
let hasShownErrorWarning = false;

export function initSlack(context: vscode.ExtensionContext): void {
	secretStorage = context.secrets;
}

export async function getToken(): Promise<string | undefined> {
	if (!secretStorage) {
		return undefined;
	}
	return await secretStorage.get(SECRET_STORAGE_SLACK_TOKEN_KEY);
}

export async function hasSlackToken(): Promise<boolean> {
	const token = await getToken();
	return !!token;
}

export async function setToken(token: string): Promise<void> {
	if (!secretStorage) {
		return;
	}
	await secretStorage.store(SECRET_STORAGE_SLACK_TOKEN_KEY, token);
}

function logError(message: string, error: unknown): void {
	logToChannel(message, error);
	if (hasShownErrorWarning) {
		return;
	}
	// One warning per session (a Slack outage would otherwise produce one per call), and it carries
	// the way to the details instead of asking the user to find the output channel themselves.
	hasShownErrorWarning = true;
	void vscode.window
		.showWarningMessage(`Slodoro: ${message}. The timer itself keeps running.`, 'Show Log')
		.then((selection) => {
			if (selection === 'Show Log') {
				void vscode.commands.executeCommand(COMMANDS.SHOW_LOG);
			}
		});
}

export async function setSlackStatus(
	token: string,
	text: string,
	emoji: string,
	expiration: number,
	action: string = 'set Slack status',
): Promise<void> {
	try {
		const response = await fetch('https://slack.com/api/users.profile.set', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${token}`,
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({
				profile: {
					status_text: text,
					status_emoji: emoji,
					status_expiration: expiration,
				},
			}),
		});

		if (!response.ok) {
			throw new Error(`HTTP ${response.status} ${response.statusText}`);
		}

		const data = (await response.json()) as { ok: boolean; error?: string };
		if (!data.ok) {
			throw new Error(data.error || 'Unknown Slack API error');
		}
		logDebug(`Slack: ${action} succeeded`, { text, emoji, expiration });
	} catch (error) {
		logError(`Failed to ${action}`, error);
	}
}

export async function clearSlackStatus(token: string): Promise<void> {
	await setSlackStatus(token, '', '', 0, 'clear Slack status');
}

export async function setSlackDnd(token: string, numMinutes: number): Promise<void> {
	try {
		const params = new URLSearchParams();
		params.append('num_minutes', numMinutes.toString());

		const response = await fetch('https://slack.com/api/dnd.setSnooze', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${token}`,
				'Content-Type': 'application/x-www-form-urlencoded',
			},
			body: params.toString(),
		});

		if (!response.ok) {
			throw new Error(`HTTP ${response.status} ${response.statusText}`);
		}

		const data = (await response.json()) as { ok: boolean; error?: string };
		if (!data.ok) {
			throw new Error(data.error || 'Unknown Slack API error');
		}
		logDebug('Slack: DND enabled', { numMinutes });
	} catch (error) {
		logError('Failed to set Slack DND', error);
	}
}

export async function endSlackDnd(token: string): Promise<void> {
	try {
		const response = await fetch('https://slack.com/api/dnd.endSnooze', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${token}`,
				'Content-Type': 'application/json',
			},
		});

		if (!response.ok) {
			throw new Error(`HTTP ${response.status} ${response.statusText}`);
		}

		const data = (await response.json()) as { ok: boolean; error?: string };
		if (!data.ok) {
			throw new Error(data.error || 'Unknown Slack API error');
		}
		logDebug('Slack: DND ended');
	} catch (error) {
		logError('Failed to end Slack DND', error);
	}
}
