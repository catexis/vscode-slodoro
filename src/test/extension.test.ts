import * as assert from 'assert';
import * as vscode from 'vscode';

const EXTENSION_ID = 'andrey.slodoro-code';

/** Commands that must be registered whatever the phase or the Workspace Trust state is. */
const EXPECTED_COMMANDS = [
	'slodoro-code.showMenu',
	'slodoro-code.start',
	'slodoro-code.pause',
	'slodoro-code.stop',
	'slodoro-code.skip',
	'slodoro-code.startPending',
	'slodoro-code.manualFocusOn',
	'slodoro-code.manualFocusOff',
	'slodoro-code.resetSession',
	'slodoro-code.setSlackToken',
	'slodoro-code.showLog',
	'slodoro-code.showDayStats',
	'slodoro-code.showWeekStats',
	'slodoro-code.openSettings',
	'slodoro-code.refreshView',
];

suite('Slodoro activation', () => {
	test('the extension is present and activates', async () => {
		const extension = vscode.extensions.getExtension(EXTENSION_ID);
		assert.ok(extension, `${EXTENSION_ID} is not installed in the test instance`);
		await extension.activate();
		assert.strictEqual(extension.isActive, true);
	});

	// `capabilities.untrustedWorkspaces.supported` is `true`, so the timer must work in Restricted
	// Mode exactly as it does in a trusted one — this test is the same assertion in both runs.
	test('every command is registered regardless of Workspace Trust', async () => {
		await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
		const registered = await vscode.commands.getCommands(true);
		for (const command of EXPECTED_COMMANDS) {
			assert.ok(
				registered.includes(command),
				`${command} is not registered (workspace trusted: ${vscode.workspace.isTrusted})`,
			);
		}
	});

	test('the durations are read from the settings with the documented defaults', () => {
		const config = vscode.workspace.getConfiguration('slodoro');
		assert.strictEqual(config.get('focusDuration'), 25);
		assert.strictEqual(config.get('shortBreakDuration'), 5);
		assert.strictEqual(config.get('longBreakDuration'), 15);
		assert.strictEqual(config.get('sessionsBeforeLongBreak'), 4);
	});
});
