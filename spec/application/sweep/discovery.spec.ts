import { describe, expect, it, vi } from 'vitest';

import { Journal } from '#application/journal';
import { discoverRepositories } from '#application/sweep/discovery';

import type { findRepositories } from '#adapters/repositories';

const { find } = vi.hoisted(() => ({
  find: vi.fn<typeof findRepositories>(),
}));

vi.mock(
  '#adapters/repositories',
  () =>
    ({ findRepositories: find }) satisfies Partial<
      typeof import('#adapters/repositories')
    >,
);

const folders: Record<string, string[]> = {
  '/a': ['/a/one', '/a/two'],
  '/b': ['/a/two', '/b/three'],
};

async function* list(folder: string): AsyncGenerator<string> {
  const found = folders[folder];
  if (!found) {
    throw new Error('unreadable');
  }
  yield* found;
}

describe('fn:discoverRepositories', () => {
  it('should yield each repository once and continue past an unreadable folder', async () => {
    find.mockImplementation(list);
    const journal = new Journal(
      { dryRun: true, service: false },
      () => undefined,
    );

    const found = await Array.fromAsync(
      discoverRepositories({ roots: ['/a', '/gone', '/b'], journal }),
    );

    expect(found).toEqual(['/a/one', '/a/two', '/b/three']);
    expect(journal.failed('/gone')).toBe(true);
  });

  it('should yield nothing more once the session is stopped', async () => {
    find.mockImplementation(list);
    const journal = new Journal(
      { dryRun: true, service: false },
      () => undefined,
    );

    const found = await Array.fromAsync(
      discoverRepositories({
        roots: ['/a'],
        journal,
        stopped: () => true,
      }),
    );

    expect(found).toEqual([]);
  });
});
