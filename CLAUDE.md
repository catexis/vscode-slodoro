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

Entry point is `src/extension.ts` (`activate`/`deactivate`). On activation it creates the log channel, wires up `state.ts` (the shared state file) and `slack.ts` (secret storage + Slack API calls), constructs the timer from the persisted state, registers the commands, and prompts for a Slack token if none is stored yet.

Module responsibilities:

- `src/types.ts` — shared types/enums and constants: `TimerPhase`, `TimerState`, `SlodoroConfig`, storage keys, `OWNER_STALE_MS`, and the `COMMANDS` map used to register/invoke all `slodoro-code.*` commands.
- `src/config.ts` — reads and validates the `slodoro.*` VS Code settings (durations, session count, Slack status text/emoji, the `slackEnabled` / `dailyStatsEnabled` / `weeklyStatsEnabled` / `osNotificationsEnabled` toggles) with clamped numeric ranges; `onConfigChange` subscribes to config changes scoped to the `slodoro` section.
- `src/log.ts` — the `Slodoro` `LogOutputChannel` plus `logInfo/logDebug/logTrace/logWarn/logError`. Every command, phase transition, ownership change and Slack call is logged; each line is tagged with a short window id because several windows write to the channel.
- `src/state.ts` — persists `TimerState` as JSON in `globalStorageUri/timer-state.json`, **not** in `globalState`: `globalState` is cached per window, so writes from one window are invisible to another until it reloads, which used to leave a second workspace window rendering a phase nobody would advance. `loadStateIfChanged()` gates a re-read on the file mtime so the 1 s poll is cheap.
- `src/history.ts` — append-only log of **fully completed** phases in `globalStorageUri/history.json` (same reasoning as `state.ts`: `globalState` is per-window). `loadHistory` caches the parsed entries behind an mtime check (same gate as `state.ts`) because the sidebar asks the statistics groups for their children on every one-second re-render. `recordCompletedPhase` deliberately bypasses that cache and re-reads the file before writing so a concurrent window's entry is not clobbered even when the filesystem's mtime resolution is coarse, and prunes entries older than `HISTORY_RETENTION_DAYS`. Phases ended by Stop/Skip and open-ended manual focus are deliberately never recorded, which is what makes "hours worked" a sum of finished intervals; the recorded length comes from `TimerState.phaseDurationSeconds` (captured at phase start) so changing a duration setting mid-phase cannot rewrite history.
- `src/stats.ts` — aggregation over the history: `startOfToday`/`startOfWeek` (local midnight, week starts Monday), `summarize`, and the `formatWorked`/`describeSummary` formatting shared by the quick pick and the statistics commands.
- `src/cycle.ts` — pure helpers over a `TimerState`: `effectivePhase`, `cyclePosition`, `cycleProgress`, `describePhase` (`"Focus 3/4"`), `nextDuePhase`, `formatDuration`, `remainingSeconds`. `cyclePosition` takes both indices modulo the cycle length, because `completedFocusSessions` can sit *on* the boundary (4 of 4) while the long break that resets it has not run yet — so `"Focus 5/4"` can never be rendered. `cycleProgress` is the matching `{ done, total }` and is the **only** thing any surface may render as "sessions done in this cycle": only a long break that actually runs resets `completedFocusSessions`, so with `longBreakEnabled` off (or the cycle length lowered mid-cycle) the raw counter grows past the cycle length, and clamping it in one place while taking it modulo in another made the sidebar dots and the phase label disagree (`●●●● 4/4` beside `Start focus 3/4`). `nextDuePhase` encodes the matching rule for Start: a long break stays due until it actually runs, so declining it (or starting a manual focus instead) still offers the long break; `resetSession` is the way out. Used by the status bar, quick pick, notifications and logs so the cycle position is described identically everywhere.
- `src/slack.ts` — owns the Slack user token (stored in `SecretStorage`, never in settings) and raw Slack Web API calls (`users.profile.set`, `dnd.setSnooze`, `dnd.endSnooze`). Errors are logged to the output channel and surfaced once via a warning message (`hasShownErrorWarning` prevents spamming).
- `src/slackIntegration.ts` — business-logic layer on top of `slack.ts`/`config.ts`: `activateFocus(durationMinutes)` sets status + DND together (using `Promise.allSettled` so one failure doesn't block the other), `deactivateFocus()` clears both. Both no-op when `slodoro.slackEnabled` is off; `deactivateFocus({ force: true })` bypasses that check and is used once by `extension.ts` when the setting flips to off, so disabling the integration cannot leave a focus status stuck in Slack. `durationMinutes === null` means an open-ended/manual focus session (no expiration, DND set to the 24h max). Both entry points go through a single serialized queue with a numbered intent: nothing in the timer awaits Slack, so ending a focus phase and starting a manual one in the same second used to let the *clear* land after the *set* (DND on, status gone). Calls now run one at a time in issue order and a superseded intent is dropped.
- `src/timer.ts` — the `PomodoroTimer` state machine. One 1 s interval both counts down and polls the shared state file.
- `src/sidebar.ts` — the activity-bar panel (`slodoro.panel`, a `TreeDataProvider`): countdown row, cycle progress dots, contextual control rows, and the Today / This Week statistics groups. It never reads the shared state itself — `extension.ts` pushes the state in through `updateSidebar`, the same value the status bar renders, so both surfaces can never disagree. The view's toolbar buttons are contributed in `package.json` and shown by `when` clauses over the `slodoro.phase` context key, which `extension.ts` sets on every state change.
- `src/statusBar.ts`, `src/quickPick.ts`, `src/notifications.ts` — UI over the state; all three render the cycle position via `cycle.ts`. `notifications.ts` also owns `notifyOperatingSystem`: VS Code has no desktop-notification API, so it shells out to `notify-send` (Linux only — the setting is inert elsewhere, as its description says) and only _informs_, since a desktop toast cannot carry the Start/Later buttons.

Two invariants the timer relies on — both were bug fixes, do not undo them:

1. **Nothing blocks on a notification.** `showInformationMessage` only resolves when the user clicks or explicitly dismisses it; an ignored notification never resolves. So a completed phase moves to `TimerPhase.Awaiting` with `pendingNext` recorded _in the state_ first, and the prompt is fired afterwards without being awaited by the state machine. The status bar shows the pending phase (`$(bell) Short break?`), so the session can always be continued even if the notification was never seen. A prompt answer is applied only if `decisionEpoch` is unchanged — every user action bumps it, so a late answer cannot resurrect a phase the user already moved past. **"Later" postpones the offer, it does not decline it**: the state stays `Awaiting` with `pendingNext` intact, so Start still begins the break that was deferred (dropping to `Idle` there lost it, and Start then offered the next focus session instead — the break could not be taken at all). Only `skip()` declines. Since the user goes on working, an explicit "Later" after a focus phase re-arms the Slack status open-ended via `activateFocus(null)` — the status set for the finished phase carried its own expiry — and `skip()`'s `Awaiting` branch clears it again. A focus phase that simply *expired* does not clear Slack at all: status and DND lapse by themselves at exactly that moment, and clearing them there raced the "Later" re-arm (DND on, status gone). Only an explicit move away from focus clears — a break actually starting (`beginPhase`), `stop()`, `skip()`, `manualFocusOff()` — which is why `completePhase` clears a focus phase only when `reason === 'skipped'`. This is deliberately *not* done for a dismissed or ignored prompt: those never resolve, so the status would be stranded.
2. **Phase ownership is heartbeat-based.** `TimerState.ownerId` marks the window that advances the phase and talks to Slack (so N windows show one prompt, not N); the owner refreshes `ownerHeartbeat` every 5 s. Any window claims a running phase whose owner has been silent for `OWNER_STALE_MS` or whose `ownerId` is `null`, which is what makes a phase survive closing the window that started it. On shutdown the owner _releases_ ownership instead of pausing the session, since another workspace window may still be running it.

`stop()` ends the current interval but keeps `completedFocusSessions`; only `resetSession()` clears the cycle. A completed long break resets it.

Keep Slack API calls out of the core timer/state modules — go through `slackIntegration.ts` so `activateFocus`/`deactivateFocus` stay the single integration point between the Pomodoro state machine and Slack.

## Conventions

- Prettier config: tabs, single quotes, 100-char print width (`.prettierrc`).
- Commands, config keys, and storage keys are centralized in `types.ts` — add new ones there rather than inlining string literals.
- Slack API errors are non-fatal by design (swallowed with logging) so a Slack outage never breaks the timer itself.
