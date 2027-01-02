import { describe, expect, it } from 'vitest';

import { readSnapshot, unchanged } from '#adapters/github/requests';

import type { Checkout } from '#domain/checkout';

const root = process.cwd();
const repo = 'alvis/xception';
// a merged request never changes its head again
const merged = {
  number: 1,
  head: 'fix/copy-safe-state',
  base: 'master',
  source: repo,
  sha: 'b96358b1b44016b4ee8bcba91556c1ee088dc521',
  open: false,
  merged: true,
};
const FIRST_COMMIT = '7d9e84539b916d7f884d2995b21249fdf2873b87';
const createCheckout = (tip: string): Checkout => ({
  root,
  path: root,
  branch: 'topic',
  tip,
});

describe('fn:readSnapshot', () => {
  it('should read the pull request history of a public repository', async () => {
    const snapshot = await readSnapshot({ root, repo });

    expect(snapshot).toMatchObject({ repo, base: 'master' });
    expect(snapshot.pulls).toContainEqual(expect.objectContaining(merged));
  });

  it('should tell contained, diverged and unpublished commits apart', async () => {
    const { isAncestor } = await readSnapshot({ root, repo });

    expect(await isAncestor(createCheckout(FIRST_COMMIT))).toBe(true);
    expect(await isAncestor(createCheckout(merged.sha))).toBe(false);
    expect(await isAncestor(createCheckout('0'.repeat(40)))).toBeUndefined();
  });
});

describe('fn:unchanged', () => {
  it('should notice a request that merged since it was last read', async () => {
    const { pulls } = await readSnapshot({ root, repo });
    const pull = pulls.find(({ number }) => number === merged.number)!;

    expect(await unchanged(root, repo, pull)).toBe(true);
    expect(
      await unchanged(root, repo, { ...pull, open: true, merged: false }),
    ).toBe(false);
  });
});
