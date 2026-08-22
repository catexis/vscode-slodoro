# Slodoro

Slodoro is a VS Code extension implementing a Pomodoro-style focus timer that syncs with Slack: while a focus session is active it sets your Slack status/emoji and enables Slack Do Not Disturb, and clears both automatically when the focus session ends.

## Features

- Pomodoro-style focus/break timer controlled from VS Code (start, pause, stop, skip)
- The status bar shows the phase, the remaining time and the position in the cycle (e.g. `12:34 3/4`)
- One shared session across all open windows: switching workspaces never interrupts a running phase
- `Stop` ends the current interval only — the completed focus sessions of the cycle are kept
  (use "Slodoro: Reset Cycle Counter" to start the cycle over)
- Manual open-ended focus sessions (no fixed duration)
- Everything the extension does is logged to the `Slodoro` output channel ("Slodoro: Show Log");
  raise its level to Debug/Trace from the output view to see state transitions and Slack calls
- Daily and weekly statistics ("Slodoro: Statistics — Today" / "— This Week"): completed focus
  sessions, hours focused and time spent on breaks. Only _fully completed_ phases are counted, so a
  phase you ended with Stop/Skip — and open-ended manual focus — never inflate the numbers. The day
  starts at local midnight, the week on Monday. Both entries can be hidden via
  `slodoro.dailyStatsEnabled` / `slodoro.weeklyStatsEnabled`
- Optional desktop (OS-level) notifications on phase transitions via `slodoro.osNotificationsEnabled`
  — **Linux only**, requires `notify-send`; the Start/Later buttons stay in the editor notification
- The editor notification offering the next phase can be turned off entirely
  (`slodoro.phaseNotificationsEnabled`, also reachable from the notification's own
  "Don't show again"); the pending phase then stays visible in the status bar and the panel
- Automatically sets a Slack status text/emoji and enables DND while focused
- Automatically clears Slack status and DND when focus ends
- Slack API failures are non-fatal — a Slack outage never interrupts the timer
- The whole Slack integration can be switched off with `slodoro.slackEnabled`; switching it off
  clears the status and DND Slodoro had set and keeps the stored token

## Requirements

Nothing, unless you use the Slack integration (it is on by default and can be disabled with
`slodoro.slackEnabled`). For it you need a Slack user token with permission to update your profile status and DND settings. You will be prompted for it on first activation; it is stored securely in VS Code's `SecretStorage`, never in settings.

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

This extension contributes settings under the `slodoro.*` namespace to configure focus/break durations, session count, the Slack status text/emoji used during focus sessions, whether the Slack integration is used at all, whether the daily/weekly statistics entries are shown, whether a phase transition shows an editor notification, and whether it also produces a desktop notification.

The timer is one shared session across all windows, so every setting is `application`-scoped: it can
only be set in your user settings and no workspace can override it. `slodoro.osNotificationsEnabled`
is `machine`-scoped instead (whether `notify-send` exists is a property of the machine, so the value
is not carried over by Settings Sync).

## Known Issues

Under active development.

## Release Notes

### 0.0.1

Initial development version.
