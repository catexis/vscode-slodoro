import * as vscode from 'vscode';
import { SECRET_STORAGE_SLACK_TOKEN_KEY } from './types';

let secretStorage: vscode.SecretStorage;
let outputChannel: vscode.OutputChannel;
let hasShownErrorWarning = false;

export function initSlack(context: vscode.ExtensionContext, channel: vscode.OutputChannel): void {
	secretStorage = context.secrets;
	outputChannel = channel;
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
	if (outputChannel) {
		outputChannel.appendLine(`[Error] ${message}: ${error}`);
	}
	if (!hasShownErrorWarning) {
		vscode.window.showWarningMessage(
			`Slodoro Slack API Error: ${message}. Check output channel for details.`,
		);
		hasShownErrorWarning = true;
	}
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
	} catch (error) {
		logError('Failed to end Slack DND', error);
	}
}
