import { existsSync, lstatSync } from 'node:fs';
import { join, normalize } from 'node:path';

import { run } from '../host/process';

import { hasHiddenChanges } from './index-state';
import { isSafePath, isGitBusy } from './safety';

import type { Checkout } from '#domain/checkout';

/** describes one registered worktree as Git last recorded it */
interface Registration {
  path: string;
  tip: string;
  branch?: string;
  locked: boolean;
}

/**
 * classifies secondary Git worktrees without claiming colocated jj workspaces
 * @param root repository directory
 * @param target restrict final verification to the checkout being removed
 * @returns secondary checkouts and protection reasons
 */
export async function listWorktrees(
  root: string,
  target?: string,
): Promise<Checkout[]> {
  const output = await run(
    root,
    'git',
    'worktree',
    'list',
    '--porcelain',
    '-z',
  );
  const checkouts: Checkout[] = [];
  for (const record of output.split('\0\0').slice(1)) {
    const registration = parseRegistration(record);
    if (!registration) {
      continue;
    }
    const { path, tip, branch } = registration;
    if (
      (target && path !== target) ||
      !isSafePath(path, root) ||
      existsSync(join(path, '.jj')) ||
      !lstatSync(join(path, '.git'), { throwIfNoEntry: false })?.isFile()
    ) {
      continue;
    }
    const protection = await findProtection(registration).catch(
      () => 'broken' as const,
    );
    checkouts.push({
      root,
      path,
      branch,
      tip,
      ...(protection && { protection }),
    });
  }

  return checkouts;
}

/**
 * reads one record of the porcelain worktree list
 * @param record null-separated fields
 * @returns registered worktree, or undefined when it has no usable checkout
 */
function parseRegistration(record: string): Registration | undefined {
  const fields = record.split('\0');
  const valueOf = (prefix: string): string | undefined =>
    fields.find((field) => field.startsWith(prefix))?.slice(prefix.length);
  const entry = fields[0]?.slice('worktree '.length);
  const tip = valueOf('HEAD ');
  if (
    !entry ||
    !tip ||
    fields.some((field) => /^(?:prunable|bare)\b/.test(field))
  ) {
    return undefined;
  }

  return {
    path: normalize(entry),
    tip,
    branch: valueOf('branch refs/heads/'),
    locked: fields.some((field) => /^locked\b/.test(field)),
  };
}

/**
 * looks for local state that removal would lose, cheapest check first
 * @param registration worktree to inspect
 * @returns first reason to keep it, or undefined for a clean worktree
 */
async function findProtection(
  registration: Registration,
): Promise<Checkout['protection']> {
  const { path, tip, locked } = registration;
  if (locked) {
    return 'locked';
  }
  if (await isGitBusy(path)) {
    return 'busy';
  }
  if ((await run(path, 'git', 'rev-parse', 'HEAD')) !== tip) {
    return 'changed';
  }
  const status = await run(
    path,
    'git',
    '--no-optional-locks',
    'status',
    '--porcelain',
    '--untracked-files=all',
    '--ignore-submodules=none',
  );
  if (status) {
    return 'dirty';
  }

  return (await hasHiddenChanges(path)) ? 'hidden' : undefined;
}
