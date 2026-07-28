# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Slodoro is a VS Code extension implementing a Pomodoro-style focus timer that syncs with Slack: while a focus session is active it sets a Slack status/emoji and enables Slack DND, and clears both when focus ends.

## Commands

- `npm run compile` — type-check, lint, and bundle with esbuild (dev)
- `npm run watch` — parallel esbuild + tsc watch mode
- `npm run package` — production build (minified, used by `vscode:prepublish`)
- `npm run check-types` — `tsc --noEmit`
- `npm run lint` — ESLint over `src`
- `npm test` — compiles tests, compiles extension, lints, then runs `vscode-test`
- `npm run format` — Prettier write across ts/json/yaml/md

Task runner shortcuts (`taskfile.yaml`, requires `task`):
- `task codequality` — runs format + check-types + lint together
- `task reinstall` — packages the extension with `vsce` and force-reinstalls it into the local VS Code (`code --install-extension`)
- `task git:diff:get` — dumps `git diff master..HEAD` to `var/git.diff`

There is no unit test suite yet under `src/test`; `vscode-test` runs whatever is compiled to `out/`.

## Architecture

Entry point is `src/extension.ts` (`activate`/`deactivate`). On activation it wires up `state.ts` (global state) and `slack.ts` (secret storage + Slack API calls), then prompts the user for a Slack token if none is stored yet.

Module responsibilities:
- `src/types.ts` — shared types/enums and constants: `TimerPhase`, `TimerState`, `SlodoroConfig`, storage keys (`GLOBAL_STATE_TIMER_KEY`, `SECRET_STORAGE_SLACK_TOKEN_KEY`), and the `COMMANDS` map used to register/invoke all `slodoro-code.*` commands.
- `src/config.ts` — reads and validates the `slodoro.*` VS Code settings (durations, session count, Slack status text/emoji) with clamped numeric ranges; `onConfigChange` subscribes to config changes scoped to the `slodoro` section.
- `src/state.ts` — persists `TimerState` in `ExtensionContext.globalState` (synced via `setKeysForSync`), independent of Slack/timer logic.
- `src/slack.ts` — owns the Slack user token (stored in `SecretStorage`, never in settings) and raw Slack Web API calls (`users.profile.set`, `dnd.setSnooze`, `dnd.endSnooze`). Errors are logged to the output channel and surfaced once via a warning message (`hasShownErrorWarning` prevents spamming).
- `src/slackIntegration.ts` — business-logic layer on top of `slack.ts`/`config.ts`: `activateFocus(durationMinutes)` sets status + DND together (using `Promise.allSettled` so one failure doesn't block the other), `deactivateFocus()` clears both. `durationMinutes === null` means an open-ended/manual focus session (no expiration, DND set to the 24h max).
- `src/notifications.ts`, `src/quickPick.ts`, `src/statusBar.ts`, `src/timer.ts` — currently empty stubs; the timer engine, status bar UI, quick-pick menu, and notifications are not yet implemented even though corresponding commands (`showMenu`, `start`, `pause`, `stop`, `skip`, `manualFocusOn/Off`, `resetSession`) are already declared in `package.json`.

When implementing the timer engine, follow the existing pattern of keeping Slack API calls out of the core timer/state modules — go through `slackIntegration.ts` so `activateFocus`/`deactivateFocus` stay the single integration point between the Pomodoro state machine and Slack.

## Conventions

- Prettier config: tabs, single quotes, 100-char print width (`.prettierrc`).
- Commands, config keys, and storage keys are centralized in `types.ts` — add new ones there rather than inlining string literals.
- Slack API errors are non-fatal by design (swallowed with logging) so a Slack outage never breaks the timer itself.
