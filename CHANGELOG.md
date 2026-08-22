# Change Log

All notable changes to the "slodoro-code" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [Unreleased]

- Initial release
- Declared `capabilities.untrustedWorkspaces` / `virtualWorkspaces` as supported, so the timer keeps
  working in Restricted Mode and in virtual workspaces instead of being disabled there
- Commands now use the `Slodoro` command `category` instead of a hardcoded title prefix, and the
  Command Palette only lists the ones that apply to the current phase
- All settings are `application`-scoped (`slodoro.osNotificationsEnabled` is `machine`-scoped), so a
  workspace can no longer override the durations or what is published to Slack
- New `slodoro.phaseNotificationsEnabled`, plus a "Don't show again" action on the phase notification
- Manifest strings moved to `package.nls.json`; added `repository`, `license`, `keywords`,
  `extensionKind`, a human-readable `displayName`, and lowered the VS Code floor to 1.75
- Status bar item has a stable id, a name and accessibility text, and sits in the left (workspace)
  group; the panel no longer rebuilds while it is hidden and the context keys are only published on
  a real change
- CI: `PR Validation` and `Build Artifact` workflows; `.vscodeignore` no longer ships `var/`,
  `.serena/`, `.continue/` and `.github/` (VSIX 199 KB → 56 KB)
