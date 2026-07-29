# Slodoro

Slodoro is a VS Code extension implementing a Pomodoro-style focus timer that syncs with Slack: while a focus session is active it sets your Slack status/emoji and enables Slack Do Not Disturb, and clears both automatically when the focus session ends.

## Features

- Pomodoro-style focus/break timer controlled from VS Code (start, pause, stop, skip)
- Manual open-ended focus sessions (no fixed duration)
- Automatically sets a Slack status text/emoji and enables DND while focused
- Automatically clears Slack status and DND when focus ends
- Slack API failures are non-fatal — a Slack outage never interrupts the timer

## Requirements

A Slack user token with permission to update your profile status and DND settings. You will be prompted for it on first activation; it is stored securely in VS Code's `SecretStorage`, never in settings.

## Extension Settings

This extension contributes settings under the `slodoro.*` namespace to configure focus/break durations, session count, and the Slack status text/emoji used during focus sessions.

## Known Issues

Under active development.

## Release Notes

### 0.0.1

Initial development version.
