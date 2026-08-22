import { defineConfig } from '@vscode/test-cli';
import * as path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);

// Two runs, because `capabilities.untrustedWorkspaces` claims the extension works in Restricted
// Mode and that claim is only worth something if it is exercised. Trust cannot be granted or
// revoked from a test, so each state needs its own launch.
export default defineConfig([
	{
		label: 'trustedWorkspaceTests',
		files: 'out/test/**/*.test.js',
		workspaceFolder: './src/test/fixtures/trusted-workspace',
		launchArgs: ['--disable-workspace-trust'],
	},
	{
		label: 'untrustedWorkspaceTests',
		files: 'out/test/**/*.test.js',
		workspaceFolder: './src/test/fixtures/untrusted-workspace',
		// A dedicated user-data-dir keeps a trust decision persisted by an earlier run from making
		// this one accidentally trusted.
		launchArgs: ['--user-data-dir', path.join(here, '.vscode-test', 'user-data-untrusted')],
	},
]);
