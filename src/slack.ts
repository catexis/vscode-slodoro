import * as vscode from 'vscode';
import { SECRET_STORAGE_SLACK_TOKEN_KEY } from './types';

let secretStorage: vscode.SecretStorage;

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
