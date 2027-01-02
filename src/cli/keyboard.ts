import { replaceControls } from './control-characters';
import { outcome, OUTCOMES } from './inventory';
import { PAGES } from './pages';

import type { Key } from 'ink';

import type { DisplayRow } from '#domain/events';

import type { Outcome } from './inventory';
import type { NavigationAction, NavigationState } from './navigation';

/** asks the watcher itself to act */
export type WatcherCommand = { type: 'quit' | 'pause' | 'scan' };

/** holds what is on screen when a key is pressed */
export interface KeyContext extends Pick<
  NavigationState,
  'page' | 'help' | 'typing' | 'filter'
> {
  attached: boolean;
  /** complete inventory, which decides the available filters */
  rows: DisplayRow[];
  /** visible inventory in display order */
  inventory: DisplayRow[];
  selected: number;
}

/**
 * translates a key into one intent for the open view
 * @param input typed text
 * @param key special keys
 * @param context what is on screen
 * @returns intent, or undefined for a key without a meaning here
 */
export function decodeKey(
  input: string,
  key: Key,
  context: KeyContext,
): NavigationAction | WatcherCommand | undefined {
  if (key.ctrl && input === 'c') {
    return { type: 'quit' };
  }
  if (key.escape) {
    return { type: 'go-back' };
  }
  if (context.typing) {
    return decodeSearchKey(input, key);
  }
  if (input === 'q') {
    return { type: 'quit' };
  }
  if (input === '?') {
    return { type: 'toggle-help' };
  }
  if (context.help) {
    return undefined;
  }
  const tab = PAGES.find(({ page }) => page === input);
  if (tab) {
    return { type: 'open-page', page: tab.page };
  }
  if (!context.attached && input === 'p') {
    return { type: 'pause' };
  }
  if (!context.attached && input === 'r') {
    return { type: 'scan' };
  }

  return context.page === '1'
    ? decodeInventoryKey(input, key, context)
    : undefined;
}

/**
 * edits the query while the search field has focus
 * @param input typed text
 * @param key special keys
 * @returns search intent, or undefined for a key that types nothing
 */
function decodeSearchKey(
  input: string,
  key: Key,
): NavigationAction | undefined {
  if (key.return) {
    return { type: 'finish-search' };
  }
  if (key.backspace || key.delete) {
    return { type: 'erase-query' };
  }
  const silent = [
    key.ctrl,
    key.meta,
    key.upArrow,
    key.downArrow,
    key.leftArrow,
    key.rightArrow,
  ].some(Boolean);

  return silent
    ? undefined
    : { type: 'type-query', text: replaceControls(input) };
}

/**
 * arranges or browses the list of checkouts
 * @param input typed text
 * @param key special keys
 * @param context what is on screen
 * @returns inventory intent, or undefined when nothing applies
 */
function decodeInventoryKey(
  input: string,
  key: Key,
  context: KeyContext,
): NavigationAction | undefined {
  const { rows, filter, inventory, selected } = context;
  const current = inventory[selected];
  if (input === 'g') {
    return { type: 'toggle-grouping', path: current?.path };
  }
  if (input === '/') {
    return { type: 'start-search' };
  }
  if (input === 'f') {
    return { type: 'choose-filter', filter: findNextFilter(rows, filter) };
  }
  if (!current) {
    return undefined;
  }
  if (key.return) {
    return { type: 'toggle-inspect', path: current.path };
  }
  const delta =
    Number(key.downArrow || input === 'j') -
    Number(key.upArrow || input === 'k');
  if (!delta) {
    return undefined;
  }
  const next = (selected + delta + inventory.length) % inventory.length;

  return { type: 'select', path: inventory[next]!.path };
}

/**
 * cycles through the outcomes that are present, then back to all
 * @param rows complete inventory
 * @param filter active filter
 * @returns next filter, or undefined to show everything
 */
function findNextFilter(
  rows: DisplayRow[],
  filter?: Outcome,
): Outcome | undefined {
  const available = OUTCOMES.filter((label) =>
    rows.some((row) => outcome(row) === label),
  );

  return filter ? available[available.indexOf(filter) + 1] : available[0];
}
