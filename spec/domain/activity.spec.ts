import { expect, it } from 'vitest';

import { indexActivity } from '#domain/activity';

import type { Pull } from '#domain/pull-requests';

const repo = 'demo/atlas';
const root: Pull = {
  number: 1,
  source: repo,
  head: 'parent',
  base: 'main',
  sha: 'a',
  open: false,
  merged: true,
  updatedAt: '2026-12-01T00:00:00Z',
};
const recent = '2026-12-24T12:00:00Z';
const newest = Date.parse(recent);

it('should rank a checkout by its newest remote descendant without joining independent stacks', () => {
  const latest = indexActivity({
    repo,
    base: 'main',
    pulls: [
      {
        ...root,
        number: 3,
        head: 'grandchild',
        base: 'child',
        sha: 'c',
        updatedAt: recent,
      },
      {
        ...root,
        number: 2,
        head: 'child',
        base: 'parent',
        sha: 'b',
        updatedAt: 'invalid',
      },
      root,
      { ...root, number: 4, head: 'other', sha: 'a' },
      {
        ...root,
        number: 5,
        source: 'fork/atlas',
        updatedAt: '2026-12-31T00:00:00Z',
      },
    ],
  });
  expect(latest({ branch: 'parent', tip: 'changed' })).toBe(newest);
  expect(latest({ tip: 'b' })).toBe(newest);
  expect(latest({ branch: 'other', tip: 'a' })).toBe(
    Date.parse(root.updatedAt!),
  );
  expect(latest({ branch: 'main', tip: 'a' })).toBeUndefined();
  expect(latest({ tip: 'missing' })).toBeUndefined();
  expect(latest({ branch: 'unrelated', tip: 'a' })).toBeUndefined();
});

it('should include fork activity on the target without confusing a same-named local branch', () => {
  const latest = indexActivity({
    repo,
    base: 'main',
    pulls: [
      root,
      {
        ...root,
        number: 2,
        source: 'fork/atlas',
        head: 'other',
        base: 'parent',
        sha: 'b',
        updatedAt: recent,
      },
    ],
  });
  expect(latest({ branch: 'parent', tip: 'a' })).toBe(newest);
  expect(latest({ branch: 'other', tip: 'b' })).toBeUndefined();
});

it('should report no activity for a stack without any usable timestamp', () => {
  const { updatedAt: _, ...undated } = root;
  const latest = indexActivity({ repo, base: 'main', pulls: [undated] });

  expect(latest({ branch: 'parent', tip: 'a' })).toBeUndefined();
  expect(latest({ tip: 'a' })).toBeUndefined();
});

it('should keep the newest time for a commit shared by independent stacks', () => {
  const latest = indexActivity({
    repo,
    base: 'main',
    pulls: [
      { ...root, updatedAt: recent },
      { ...root, number: 2, head: 'other' },
    ],
  });

  expect(latest({ tip: 'a' })).toBe(newest);
});

it('should not attribute a default branch head to a detached commit', () => {
  const latest = indexActivity({
    repo,
    base: 'main',
    pulls: [{ ...root, head: 'main', base: 'release', sha: 'm' }],
  });

  expect(latest({ tip: 'm' })).toBeUndefined();
});

it('should ignore a request without any branch besides the default one', () => {
  const latest = indexActivity({
    repo,
    base: 'main',
    pulls: [{ ...root, source: null }],
  });

  expect(latest({ branch: 'parent', tip: 'a' })).toBeUndefined();
});
