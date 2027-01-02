import { join } from 'node:path';

import { createRepository } from './repository';

import type { TestContext } from 'vitest';

import type { Repository } from './repository';

/** public pull request that merged, so GitHub's answer about it is settled */
const MERGED = {
  repo: 'alvis/xception',
  number: 1,
  branch: 'fix/copy-safe-state',
};

/** adds a worktree that GitHub reports as merged */
export interface FinishedCheckout extends Repository {
  path: string;
  repo: string;
}

/**
 * checks out the head of a merged public pull request in a disposable worktree
 * @param context active test
 * @returns repository and the finished worktree
 */
export function createFinishedCheckout(context: TestContext): FinishedCheckout {
  const repository = createRepository(context);
  const { dir, git } = repository;
  const { repo, number, branch } = MERGED;
  const path = join(dir, 'finished');
  git('remote', 'set-url', 'origin', `https://github.com/${repo}.git`);
  git('fetch', '--quiet', '--depth=1', 'origin', `refs/pull/${number}/head`);
  git('worktree', 'add', '-b', branch, path, 'FETCH_HEAD');

  return { ...repository, path, repo };
}
