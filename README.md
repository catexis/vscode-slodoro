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

## How to Obtain a Slack Token

To allow Slodoro to update your Slack status and Do Not Disturb settings, you need to generate a personal user token. Follow these steps:

1. Go to the [Slack API Apps page](https://api.slack.com/apps) and click **Create New App**.
2. Select **Blank app** (or **From scratch**).
3. Enter an app name (e.g., "VS Code Slodoro") and select your workspace. Click **Create App**.
4. In the left sidebar, navigate to **OAuth & Permissions**.
5. Scroll down to the **Scopes** block. Under **User Token Scopes**, click **Add an OAuth Scope** and add the following two permissions:
   - `users.profile:write` (required to change your status text and icon)
   - `dnd:write` (required to manage your Do Not Disturb schedule)
6. Scroll back to the top of the page and click **Install to Workspace**.
7. Confirm the authorization request.
8. Copy the generated **User OAuth Token** (it must start with `xoxp-`).

Provide this token when the extension prompts you in VS Code, or use the "Slodoro: Set Slack Token" command from the Command Palette.

## Extension Settings

This extension contributes settings under the `slodoro.*` namespace to configure focus/break durations, session count, and the Slack status text/emoji used during focus sessions.

## Known Issues

Under active development.

## Release Notes

### 0.0.1

Initial development version.
