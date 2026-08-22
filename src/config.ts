import * as vscode from 'vscode';
import { SlodoroConfig } from './types';

const DEFAULTS = {
	focusDuration: 25,
	shortBreakDuration: 5,
	longBreakDuration: 15,
	sessionsBeforeLongBreak: 4,
	longBreakEnabled: true,
	slackEnabled: true,
	slackStatusText: 'Focusing',
	slackStatusEmoji: ':tomato:',
	dailyStatsEnabled: true,
	weeklyStatsEnabled: true,
	osNotificationsEnabled: false,
	phaseNotificationsEnabled: true,
	fullFocusTrackingEnabled: false,
};

/**
 * Last read configuration. Cleared by `initConfig`'s listener (and defensively by every
 * `onConfigChange` subscription) so a stale value can never outlive a settings change.
 */
let cachedConfig: SlodoroConfig | null = null;

/**
 * Starts invalidating the cached configuration on settings changes. Call once, before the first
 * `getConfig()`, so the cache can never be older than the last change VS Code reported.
 */
export function initConfig(context: vscode.ExtensionContext): void {
	cachedConfig = null;
	context.subscriptions.push(
		vscode.workspace.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration('slodoro')) {
				cachedConfig = null;
			}
		}),
	);
}

function validateNumber(value: unknown, min: number, max: number, defaultValue: number): number {
	if (typeof value !== 'number' || isNaN(value) || !Number.isInteger(value)) {
		return defaultValue;
	}
	if (value < min) {
		return min;
	}
	if (value > max) {
		return max;
	}
	return value;
}

export function getConfig(): SlodoroConfig {
	// The sidebar rebuilds its rows and the status bar re-renders once a second, and both ask for
	// the configuration while doing so; re-reading it from the workspace every time is pure
	// overhead, since the values only change when VS Code tells us they did (`onConfigChange`).
	if (cachedConfig) {
		return cachedConfig;
	}

	const config = vscode.workspace.getConfiguration('slodoro');

	cachedConfig = {
		focusDuration: validateNumber(config.get('focusDuration'), 10, 50, DEFAULTS.focusDuration),
		shortBreakDuration: validateNumber(
			config.get('shortBreakDuration'),
			3,
			15,
			DEFAULTS.shortBreakDuration,
		),
		longBreakDuration: validateNumber(
			config.get('longBreakDuration'),
			10,
			30,
			DEFAULTS.longBreakDuration,
		),
		sessionsBeforeLongBreak: validateNumber(
			config.get('sessionsBeforeLongBreak'),
			1,
			10,
			DEFAULTS.sessionsBeforeLongBreak,
		),
		longBreakEnabled: config.get<boolean>('longBreakEnabled', DEFAULTS.longBreakEnabled),
		slackEnabled: config.get<boolean>('slackEnabled', DEFAULTS.slackEnabled),
		slackStatusText: config.get<string>('slackStatusText', DEFAULTS.slackStatusText),
		slackStatusEmoji: config.get<string>('slackStatusEmoji', DEFAULTS.slackStatusEmoji),
		dailyStatsEnabled: config.get<boolean>('dailyStatsEnabled', DEFAULTS.dailyStatsEnabled),
		weeklyStatsEnabled: config.get<boolean>('weeklyStatsEnabled', DEFAULTS.weeklyStatsEnabled),
		osNotificationsEnabled: config.get<boolean>(
			'osNotificationsEnabled',
			DEFAULTS.osNotificationsEnabled,
		),
		phaseNotificationsEnabled: config.get<boolean>(
			'phaseNotificationsEnabled',
			DEFAULTS.phaseNotificationsEnabled,
		),
		fullFocusTrackingEnabled: config.get<boolean>(
			'fullFocusTrackingEnabled',
			DEFAULTS.fullFocusTrackingEnabled,
		),
	};

	return cachedConfig;
}

/**
 * Turns the phase-transition notification off for good — the "Don't show again" action. The setting
 * is `application`-scoped, so it can only be written to the user (global) target.
 */
export async function disablePhaseNotifications(): Promise<void> {
	await vscode.workspace
		.getConfiguration('slodoro')
		.update('phaseNotificationsEnabled', false, vscode.ConfigurationTarget.Global);
}

export function onConfigChange(callback: () => void): vscode.Disposable {
	return vscode.workspace.onDidChangeConfiguration((e) => {
		if (e.affectsConfiguration('slodoro')) {
			// Listener order between our own subscriptions is not something to rely on, so the
			// cache is dropped here too: a callback must never observe pre-change values.
			cachedConfig = null;
			callback();
		}
	});
}
