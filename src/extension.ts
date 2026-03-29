import * as vscode from 'vscode';
import { COMMANDS } from './types';
import { initState } from './state';
import { initSlack, hasSlackToken, setToken } from './slack';

let outputChannel: vscode.OutputChannel;

export async function activate(context: vscode.ExtensionContext) {
	outputChannel = vscode.window.createOutputChannel('Slodoro');
	context.subscriptions.push(outputChannel);

	initState(context);
	initSlack(context, outputChannel);

	const tokenExists = await hasSlackToken();
	if (!tokenExists) {
		promptForSlackToken();
	}

	const setTokenCommand = vscode.commands.registerCommand(COMMANDS.SET_SLACK_TOKEN, async () => {
		await promptForSlackToken(true);
	});

	context.subscriptions.push(setTokenCommand);

	outputChannel.appendLine('Slodoro is now active.');
}

async function promptForSlackToken(forcePrompt: boolean = false): Promise<void> {
	if (!forcePrompt) {
		const selection = await vscode.window.showInformationMessage(
			'Slodoro: Slack token is missing. Add it to enable status and DND sync.',
			'Add Token',
			'Skip',
		);

		if (selection !== 'Add Token') {
			return;
		}
	}

	const token = await vscode.window.showInputBox({
		prompt: 'Enter your Slack User Token (starts with xoxp-)',
		password: true,
		ignoreFocusOut: true,
	});

	if (token) {
		await setToken(token);
		if (outputChannel) {
			outputChannel.appendLine('Slack token saved.');
		}
		vscode.window.showInformationMessage('Slodoro: Slack token configured successfully.');
	}
}

export function deactivate() {}
