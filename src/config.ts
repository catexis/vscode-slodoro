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
	fullFocusTrackingEnabled: false,
};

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
	const config = vscode.workspace.getConfiguration('slodoro');

	return {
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
		fullFocusTrackingEnabled: config.get<boolean>(
			'fullFocusTrackingEnabled',
			DEFAULTS.fullFocusTrackingEnabled,
		),
	};
}

export function onConfigChange(callback: () => void): vscode.Disposable {
	return vscode.workspace.onDidChangeConfiguration((e) => {
		if (e.affectsConfiguration('slodoro')) {
			callback();
		}
	});
}
