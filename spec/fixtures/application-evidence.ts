import type { Snapshot } from '#adapters/github/requests';
import type { Checkout } from '#domain/checkout';
import type { Pull } from '#domain/pull-requests';

/**
 * builds a linked worktree on a topic branch
 * @param overrides fields that differ
 * @returns unprotected checkout
 */
export function createCheckout(overrides: Partial<Checkout> = {}): Checkout {
  return {
    root: '/code/repo',
    path: '/code/topic',
    branch: 'topic',
    tip: 'abc',
    ...overrides,
  };
}

/**
 * builds a request from the topic branch that was merged into main
 * @param overrides fields that differ
 * @returns pull request
 */
export function createPull(overrides: Partial<Pull> = {}): Pull {
  return {
    number: 1,
    head: 'topic',
    base: 'main',
    sha: 'abc',
    open: false,
    merged: true,
    source: 'demo/repo',
    ...overrides,
  };
}

/**
 * builds repository evidence in which GitHub does not contain unlisted tips
 * @param overrides fields that differ
 * @returns evidence that every request filter can run against
 */
export function createSnapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    repo: 'demo/repo',
    base: 'main',
    pulls: [createPull()],
    isAncestor: async () => false,
    ...overrides,
  };
}
