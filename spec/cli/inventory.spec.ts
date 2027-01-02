import { expect, it } from 'vitest';

import { orderInventory, outcome, windowRows } from '#cli/inventory';

import type { DisplayRow } from '#domain/events';

const repo = 'demo/atlas';
const newest = Date.parse('2026-12-24T12:00:00Z');

it('should rank repositories by their newest checkout and preserve ties ahead of undated rows', () => {
  const row: DisplayRow = {
    name: 'feature/x',
    repo,
    kind: 'Git',
    path: 'x',
    reason: 'Pull request open',
    status: 'OPEN',
  };
  const rows: DisplayRow[] = [
    { ...row, path: 'unknown', repo: 'demo/unknown' },
    row,
    { ...row, path: 'middle', repo: 'demo/other', updatedAt: newest - 1 },
    { ...row, path: 'first', updatedAt: newest, status: 'PREVIEW' },
    { ...row, path: 'second', updatedAt: newest },
  ];
  const layout = { byOutcome: false, query: '' };
  const ordered = orderInventory(rows, layout);
  expect(ordered.map((item) => item.path)).toStrictEqual([
    'first',
    'second',
    'x',
    'middle',
    'unknown',
  ]);
  expect(
    orderInventory(rows, { ...layout, filter: 'Would remove' }).map(
      (item) => item.path,
    ),
  ).toStrictEqual(['first']);
  const visible = windowRows(ordered, {
    selected: 3,
    lines: 4,
    byOutcome: false,
  });
  expect(visible.map((item) => item.heading)).toStrictEqual([
    repo,
    'demo/other',
  ]);
  expect(visible.at(-1)?.row.path).toBe('middle');
});

const checkout: DisplayRow = {
  name: 'Feature/Login',
  repo,
  kind: 'Git',
  path: 'login',
  reason: 'Pull request open',
  status: 'OPEN',
};

it('should never present stale or failed evidence as removable', () => {
  const rows: DisplayRow[] = [
    { ...checkout, status: 'PREVIEW', stale: true },
    { ...checkout, status: 'ERROR' },
    { ...checkout, status: 'LOCKED' },
    { ...checkout, status: 'PROTECTED' },
    { ...checkout, status: 'PREVIEW' },
    checkout,
  ];

  expect(rows.map(outcome)).toStrictEqual([
    'Needs attention',
    'Needs attention',
    'Protected',
    'Protected',
    'Would remove',
    'Waiting',
  ]);
});

it('should search text case-insensitively and match #number against request numbers only', () => {
  const rows: DisplayRow[] = [
    { ...checkout, path: 'numbered', pr: 12 },
    { ...checkout, path: 'elsewhere', pr: 312 },
    { ...checkout, path: 'unnumbered', name: 'hotfix-12' },
  ];
  const find = (query: string): string[] =>
    orderInventory(rows, { byOutcome: true, query }).map((row) => row.path);

  expect(['#12', 'LOGIN', 'hotfix'].map(find)).toStrictEqual([
    ['numbered'],
    ['numbered', 'elsewhere'],
    ['unnumbered'],
  ]);
});

it('should group the visible window by decision when asked', () => {
  const rows: DisplayRow[] = [
    { ...checkout, status: 'PREVIEW' },
    { ...checkout, path: 'other', repo: 'demo/other', status: 'PREVIEW' },
  ];

  expect(
    windowRows(rows, { selected: 1, lines: 10, byOutcome: true }).map(
      (item) => item.heading,
    ),
  ).toStrictEqual(['Would remove', undefined]);
});
