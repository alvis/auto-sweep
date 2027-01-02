import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { listWorktrees } from './checkouts/git';
import { KEEP_STALE, listWorkspaces } from './checkouts/jj';

import { runToCompletion } from './host/process';
import { readOrigin } from './repositories';

import type { Checkout } from '#domain/checkout';

/** binds the last local check to the active scan */
interface RemovalParams {
  checkout: Checkout;
  repository: string;
  allowed: () => boolean;
}

/**
 * collects secondary checkouts from both local registries
 * @param root repository directory
 * @param target restrict final verification to the checkout being removed
 * @returns checkouts owned by Git or jj
 */
export async function listCheckouts(
  root: string,
  target?: string,
): Promise<Checkout[]> {
  const checkouts: Checkout[] = [];
  if (existsSync(join(root, '.git'))) {
    checkouts.push(...(await listWorktrees(root, target)));
  }
  if (existsSync(join(root, '.jj'))) {
    checkouts.push(...(await listWorkspaces(root, target)));
  }

  return checkouts;
}

/**
 * rechecks the origin and checkout identity immediately before permanent removal
 * @param params previously verified checkout, origin and live pause guard
 * @returns whether the directory disappeared
 */
export async function removeCheckout(params: RemovalParams): Promise<boolean> {
  const { checkout, repository, allowed } = params;
  if (checkout.protection || (await readOrigin(checkout.root)) !== repository) {
    return false;
  }
  const current = await listCheckouts(checkout.root, checkout.path);
  if (
    current.every(
      (candidate) =>
        !(
          !candidate.protection &&
          candidate.path === checkout.path &&
          candidate.tip === checkout.tip &&
          candidate.workspace === checkout.workspace &&
          candidate.branch === checkout.branch
        ),
    ) ||
    !allowed()
  ) {
    return false;
  }
  if (checkout.workspace) {
    // target the workspace itself because jj refuses to run from a stale primary.
    await runToCompletion(
      checkout.root,
      'jj',
      KEEP_STALE,
      '-R',
      checkout.path,
      'workspace',
      'remove',
      '--',
      checkout.workspace,
    );
  } else {
    await runToCompletion(
      checkout.root,
      'git',
      'worktree',
      'remove',
      '--',
      checkout.path,
    );
  }

  return !existsSync(checkout.path);
}
