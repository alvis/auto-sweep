import { describe, expect, it } from 'vitest';

import { decodeKey } from '#cli/keyboard';

import type { Key } from 'ink';

import type { KeyContext } from '#cli/keyboard';
import type { DisplayRow } from '#domain/events';

const ESCAPE = '\u{1B}';
const BELL = '\u{7}';
const plain: Key = {
  upArrow: false,
  downArrow: false,
  leftArrow: false,
  rightArrow: false,
  pageDown: false,
  pageUp: false,
  home: false,
  end: false,
  return: false,
  escape: false,
  ctrl: false,
  shift: false,
  tab: false,
  backspace: false,
  delete: false,
  meta: false,
  super: false,
  hyper: false,
  capsLock: false,
  numLock: false,
};
const open: DisplayRow = {
  name: 'a',
  repo: 'demo/app',
  kind: 'Git',
  path: '/a',
  status: 'OPEN',
  reason: 'Pull request open',
};
const preview: DisplayRow = { ...open, path: '/b', status: 'PREVIEW' };
const context: KeyContext = {
  page: '1',
  help: false,
  typing: false,
  attached: false,
  rows: [open, preview],
  inventory: [open, preview],
  selected: 0,
};

describe('fn:decodeKey', () => {
  it('should quit on Ctrl+C even while typing a search', () => {
    expect(
      decodeKey('c', { ...plain, ctrl: true }, { ...context, typing: true }),
    ).toEqual({ type: 'quit' });
  });

  it('should treat command letters as search text while typing', () => {
    const typing = { ...context, typing: true };

    expect(
      ['q', 'p', 'r', `${ESCAPE}[31mx${BELL}`].map((input) =>
        decodeKey(input, plain, typing),
      ),
    ).toEqual(
      ['q', 'p', 'r', 'x'].map((text) => ({ type: 'type-query', text })),
    );
  });

  it('should edit and finish the search with editing keys', () => {
    const typing = { ...context, typing: true };

    expect(
      [{ return: true }, { backspace: true }, { delete: true }].map((key) =>
        decodeKey('', { ...plain, ...key }, typing),
      ),
    ).toEqual([
      { type: 'finish-search' },
      { type: 'erase-query' },
      { type: 'erase-query' },
    ]);
  });

  it('should ignore keys that type nothing while searching', () => {
    const typing = { ...context, typing: true };
    const keys = [
      'ctrl',
      'meta',
      'upArrow',
      'downArrow',
      'leftArrow',
      'rightArrow',
    ] as const;

    expect(
      keys.map((name) => decodeKey('x', { ...plain, [name]: true }, typing)),
    ).toEqual(keys.map(() => undefined));
  });

  it('should withhold watcher commands from an attached or help screen', () => {
    for (const blocked of [{ attached: true }, { help: true }]) {
      expect(
        ['p', 'r'].map((input) =>
          decodeKey(input, plain, { ...context, ...blocked }),
        ),
      ).toEqual([undefined, undefined]);
    }
  });

  it('should keep inventory keys inert on other pages', () => {
    expect(decodeKey('g', plain, { ...context, page: '2' })).toBeUndefined();
  });

  it('should move the selection and wrap at both ends', () => {
    expect(
      [
        decodeKey('j', plain, context),
        decodeKey('', { ...plain, downArrow: true }, context),
        decodeKey('k', plain, context),
        decodeKey('', { ...plain, upArrow: true }, context),
        decodeKey('j', plain, { ...context, selected: 1 }),
      ].map((intent) => intent),
    ).toEqual(
      ['/b', '/b', '/b', '/b', '/a'].map((path) => ({ type: 'select', path })),
    );
  });

  it('should ignore unassigned keys on a selected checkout', () => {
    expect(decodeKey('z', plain, context)).toBeUndefined();
  });

  it('should act on nothing but view controls without a selected checkout', () => {
    const empty = { ...context, rows: [], inventory: [] };

    expect(
      [
        decodeKey('j', plain, empty),
        decodeKey('', { ...plain, return: true }, empty),
        decodeKey('g', plain, empty),
        decodeKey('f', plain, empty),
      ].map((intent) => intent),
    ).toEqual([
      undefined,
      undefined,
      { type: 'toggle-grouping' },
      { type: 'choose-filter' },
    ]);
  });

  it('should cycle only through outcomes that are present, then show all', () => {
    expect(
      ([undefined, 'Would remove', 'Waiting'] as const).map((filter) =>
        decodeKey('f', plain, { ...context, filter }),
      ),
    ).toEqual(
      ['Would remove', 'Waiting', undefined].map((filter) => ({
        type: 'choose-filter',
        filter,
      })),
    );
  });
});
