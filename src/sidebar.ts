import * as vscode from 'vscode';
import { COMMANDS, RUNNING_PHASES, TimerPhase, TimerState, VIEW_ID, phaseLabel } from './types';
import {
	cyclePosition,
	cycleProgress,
	describePhase,
	formatDuration,
	nextDuePhase,
	remainingSeconds,
} from './cycle';
import { getConfig } from './config';
import { StatsSummary, formatWorked, summarizeToday, summarizeWeek } from './stats';

/**
 * Sections of the sidebar tree. `getChildren` is called with the parent item, so each group only
 * needs to know its own id.
 */
type GroupId = 'controls' | 'today' | 'week' | 'other';

class SlodoroItem extends vscode.TreeItem {
	constructor(
		label: string,
		options: {
			/**
			 * Stable handle for the row, independent of its label — the countdown's label changes
			 * every second, and two rows could otherwise collide on an identical label.
			 */
			id: string;
			description?: string;
			tooltip?: string;
			icon?: string;
			command?: string;
			group?: GroupId;
			collapsible?: vscode.TreeItemCollapsibleState;
		},
	) {
		super(label, options.collapsible ?? vscode.TreeItemCollapsibleState.None);
		this.id = options.id;
		this.description = options.description;
		this.tooltip = options.tooltip;
		if (options.icon) {
			this.iconPath = new vscode.ThemeIcon(options.icon);
		}
		if (options.command) {
			this.command = { command: options.command, title: label };
		}
		this.groupId = options.group;
	}

	readonly groupId?: GroupId;
}

function group(id: GroupId, label: string, icon: string): SlodoroItem {
	return new SlodoroItem(label, {
		id: `group:${id}`,
		group: id,
		icon,
		collapsible: vscode.TreeItemCollapsibleState.Expanded,
	});
}

/** Icon matching the phase, shared by the countdown row and the view title. */
function phaseIcon(state: TimerState): string {
	switch (state.phase) {
		case TimerPhase.Focus:
		case TimerPhase.ManualFocus:
			return 'flame';
		case TimerPhase.ShortBreak:
		case TimerPhase.LongBreak:
			return 'coffee';
		case TimerPhase.Paused:
			return 'debug-pause';
		case TimerPhase.Awaiting:
			return 'bell';
		case TimerPhase.Idle:
			return 'clock';
	}
}

/**
 * The countdown row. A tree item cannot change its font size, so the digits are spaced out and
 * kept alone on the row to read as the panel's headline; the same value is repeated in the view
 * title (see `updateSidebar`).
 */
function timerItem(state: TimerState): SlodoroItem {
	const icon = phaseIcon(state);

	if (state.phase === TimerPhase.Idle) {
		return new SlodoroItem('— — : — —', {
			id: 'timer',
			description: 'Idle',
			icon,
			command: COMMANDS.START,
		});
	}
	if (state.phase === TimerPhase.ManualFocus) {
		return new SlodoroItem('MANUAL', { id: 'timer', description: 'Focus without a timer', icon });
	}
	if (state.phase === TimerPhase.Awaiting) {
		const next = describePhase(state, state.pendingNext ?? TimerPhase.Focus);
		return new SlodoroItem(`${next}?`, {
			id: 'timer',
			description: 'waiting to start',
			icon,
			command: COMMANDS.START_PENDING,
		});
	}

	const digits = formatDuration(remainingSeconds(state)).split('').join(' ');
	// A paused countdown is frozen, so the row must say so — otherwise it is indistinguishable
	// from a running one at a glance.
	const suffix = state.phase === TimerPhase.Paused ? ' · paused' : '';
	return new SlodoroItem(digits, {
		id: 'timer',
		description: `${describePhase(state)}${suffix}`,
		icon,
	});
}

/** `●●○○ — 2/4 focus sessions` — where the current phase sits in the long-break cycle. */
function cycleItem(state: TimerState): SlodoroItem {
	const { done, total } = cycleProgress(state);
	const position = cyclePosition(state);
	const dots = '●'.repeat(done) + '○'.repeat(Math.max(0, total - done));

	return new SlodoroItem(dots, {
		id: 'cycle',
		// `describePhase` resolves the *effective* phase, so a paused focus still reads "Focus 2/4"
		// here exactly as it does in the status bar and the notifications, instead of "Paused 2/4".
		description: position ? describePhase(state) : `${done}/${total}`,
		tooltip: `${done} of ${total} focus sessions completed in this cycle · ${state.totalCompletedFocusSessions} in total`,
		icon: 'run-all',
	});
}

function controlItems(state: TimerState): SlodoroItem[] {
	const items: SlodoroItem[] = [];

	if (state.phase === TimerPhase.Awaiting && state.pendingNext) {
		items.push(
			new SlodoroItem(`Start ${describePhase(state, state.pendingNext).toLowerCase()}`, {
				id: 'control:startPending',
				icon: 'play',
				command: COMMANDS.START_PENDING,
			}),
			// Same command, so the same icon as "Skip Phase" below — declining the offer and
			// skipping a running phase are one action.
			new SlodoroItem('Skip it', {
				id: 'control:skipPending',
				icon: 'chevron-right',
				command: COMMANDS.SKIP,
			}),
		);
	}

	if (state.phase === TimerPhase.Idle) {
		items.push(
			new SlodoroItem('Start', {
				id: 'control:start',
				description: describePhase(state, nextDuePhase(state)).toLowerCase(),
				icon: 'play',
				command: COMMANDS.START,
			}),
		);
	}

	if (state.phase === TimerPhase.Paused) {
		items.push(
			new SlodoroItem('Resume', {
				id: 'control:resume',
				description: `${formatDuration(remainingSeconds(state))} left`,
				icon: 'play',
				command: COMMANDS.START,
			}),
		);
	}

	if (RUNNING_PHASES.includes(state.phase)) {
		items.push(
			new SlodoroItem('Pause', {
				id: 'control:pause',
				icon: 'debug-pause',
				command: COMMANDS.PAUSE,
			}),
			new SlodoroItem('Skip Phase', {
				id: 'control:skip',
				icon: 'chevron-right',
				command: COMMANDS.SKIP,
			}),
		);
	}

	if (state.phase !== TimerPhase.Idle) {
		items.push(
			new SlodoroItem('Stop', {
				id: 'control:stop',
				description: 'the cycle counter is kept',
				icon: 'stop',
				command: COMMANDS.STOP,
			}),
		);
	}

	if (state.phase === TimerPhase.Idle) {
		items.push(
			new SlodoroItem('Manual Focus On', {
				id: 'control:manualFocusOn',
				icon: 'flame',
				command: COMMANDS.MANUAL_FOCUS_ON,
			}),
		);
	}

	if (state.phase === TimerPhase.ManualFocus) {
		items.push(
			new SlodoroItem('Manual Focus Off', {
				id: 'control:manualFocusOff',
				icon: 'circle-slash',
				command: COMMANDS.MANUAL_FOCUS_OFF,
			}),
		);
	}

	if (state.completedFocusSessions > 0) {
		const progress = cycleProgress(state);
		items.push(
			new SlodoroItem('Reset Cycle Counter', {
				id: 'control:resetSession',
				description: `${progress.done}/${progress.total} done`,
				icon: 'refresh',
				command: COMMANDS.RESET_SESSION,
			}),
		);
	}

	return items;
}

/** `group` scopes the row ids, since Today and This Week render the same three labels. */
function summaryItems(group: 'today' | 'week', summary: StatsSummary): SlodoroItem[] {
	return [
		new SlodoroItem('Focus sessions', {
			id: `${group}:sessions`,
			description: String(summary.focusSessions),
			icon: 'check',
		}),
		new SlodoroItem('Focused', {
			id: `${group}:focused`,
			description: formatWorked(summary.focusSeconds),
			icon: 'flame',
		}),
		new SlodoroItem('On breaks', {
			id: `${group}:breaks`,
			description: formatWorked(summary.breakSeconds),
			icon: 'coffee',
		}),
	];
}

function otherItems(): SlodoroItem[] {
	const config = getConfig();
	const items = [
		new SlodoroItem('Settings', {
			id: 'other:settings',
			icon: 'gear',
			command: COMMANDS.OPEN_SETTINGS,
		}),
		new SlodoroItem('Show Log', { id: 'other:log', icon: 'output', command: COMMANDS.SHOW_LOG }),
	];
	if (config.slackEnabled) {
		items.push(
			new SlodoroItem('Set Slack Token', {
				id: 'other:slackToken',
				icon: 'key',
				command: COMMANDS.SET_SLACK_TOKEN,
			}),
		);
	}
	return items;
}

/**
 * Renders the timer, its controls and the statistics as a native tree. The state is pushed in
 * from `extension.ts` (`update`) rather than read here, so every window shows the state its own
 * timer instance holds — the same source the status bar renders from.
 */
export class SlodoroViewProvider implements vscode.TreeDataProvider<SlodoroItem> {
	private readonly changeEmitter = new vscode.EventEmitter<SlodoroItem | undefined>();
	readonly onDidChangeTreeData = this.changeEmitter.event;
	private state: TimerState;
	/** A state arrived while the view was hidden; render it once the view is shown again. */
	private renderPending = false;

	constructor(initialState: TimerState) {
		this.state = initialState;
	}

	/**
	 * Takes the new state. The refresh is skipped while the view is hidden: the timer pushes a
	 * state every second and rebuilding a tree nobody is looking at (including the statistics
	 * groups, which read the history file) is wasted work.
	 */
	update(state: TimerState, options: { visible: boolean }): void {
		this.state = state;
		if (!options.visible) {
			this.renderPending = true;
			return;
		}
		this.renderPending = false;
		this.changeEmitter.fire(undefined);
	}

	/** Renders the state that arrived while the view was hidden. */
	flush(): void {
		if (this.renderPending) {
			this.renderPending = false;
			this.changeEmitter.fire(undefined);
		}
	}

	getTreeItem(element: SlodoroItem): vscode.TreeItem {
		return element;
	}

	getChildren(element?: SlodoroItem): SlodoroItem[] {
		if (!element) {
			return this.rootItems();
		}
		switch (element.groupId) {
			case 'controls':
				return controlItems(this.state);
			case 'today':
				return summaryItems('today', summarizeToday());
			case 'week':
				return summaryItems('week', summarizeWeek());
			case 'other':
				return otherItems();
			default:
				return [];
		}
	}

	private rootItems(): SlodoroItem[] {
		const config = getConfig();
		const items = [timerItem(this.state), cycleItem(this.state)];

		items.push(group('controls', 'Controls', 'list-unordered'));
		if (config.dailyStatsEnabled) {
			items.push(group('today', 'Today', 'calendar'));
		}
		if (config.weeklyStatsEnabled) {
			items.push(group('week', 'This Week', 'graph'));
		}
		items.push(group('other', 'More', 'ellipsis'));
		return items;
	}

	dispose(): void {
		this.changeEmitter.dispose();
	}
}

export function createSidebar(initialState: TimerState): {
	provider: SlodoroViewProvider;
	view: vscode.TreeView<SlodoroItem>;
	visibilityListener: vscode.Disposable;
} {
	const provider = new SlodoroViewProvider(initialState);
	const view = vscode.window.createTreeView(VIEW_ID, { treeDataProvider: provider });
	// Updates are dropped while the view is hidden, so the last one has to be replayed when it
	// becomes visible again — otherwise the panel would open on a stale countdown.
	const visibilityListener = view.onDidChangeVisibility((e) => {
		if (e.visible) {
			provider.flush();
		}
	});
	return { provider, view, visibilityListener };
}

/** Pushes the state into the tree and mirrors the countdown in the view title. */
export function updateSidebar(
	provider: SlodoroViewProvider,
	view: vscode.TreeView<SlodoroItem>,
	state: TimerState,
): void {
	provider.update(state, { visible: view.visible });
	// Kept outside the visibility check: a hidden view still has to open on the current title, and
	// the equality guard already makes an unchanged value free.
	const description = titleDescription(state);
	if (view.description !== description) {
		view.description = description;
	}
}

function titleDescription(state: TimerState): string {
	switch (state.phase) {
		case TimerPhase.Idle:
			return 'idle';
		case TimerPhase.ManualFocus:
			return 'manual focus';
		case TimerPhase.Awaiting:
			return `${phaseLabel(state.pendingNext ?? TimerPhase.Focus).toLowerCase()}?`;
		case TimerPhase.Paused:
			// The title is all that is visible when the panel is collapsed, so a frozen countdown
			// has to be labelled as paused rather than looking like a running one.
			return `paused · ${formatDuration(remainingSeconds(state))}`;
		default:
			return `${formatDuration(remainingSeconds(state))} · ${describePhase(state)}`;
	}
}
