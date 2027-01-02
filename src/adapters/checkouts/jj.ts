import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { forEachLimited } from '#kernel/concurrency';

import { run } from '../host/process';

import { hasHiddenChanges } from './index-state';
import { isSafePath, isGitBusy } from './safety';
import { hasUntrackedFiles } from './untracked';

import type { Checkout } from '#domain/checkout';

const WORKSPACE_LIMIT = 3;
/** reports a stale workspace instead of rewriting its files, whatever the user configured */
export const KEEP_STALE = '--config=snapshot.auto-update-stale=false';

/**
 * classifies secondary jj workspaces by their working-copy state
 * @param root repository directory
 * @param target restrict final verification to the checkout being removed
 * @returns workspace candidates and protection reasons
 */
export async function listWorkspaces(
  root: string,
  target?: string,
): Promise<Checkout[]> {
  const records = await run(
    root,
    'jj',
    '--ignore-working-copy',
    'workspace',
    'list',
    '-T',
    'name ++ "\\0" ++ root ++ "\\0"',
  );
  const checkouts: Checkout[] = [];
  const fields = records.split('\0');
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const workspace = fields[i]!;
    const path = fields[i + 1]!;
    if (
      (target && path !== target) ||
      !workspace ||
      !path ||
      !isSafePath(path, root)
    ) {
      continue;
    }
    const marker = join(path, '.jj', 'repo');
    if (!lstatSync(marker, { throwIfNoEntry: false })?.isFile()) {
      continue;
    }
    checkouts.push({ root, path, workspace, tip: '' });
  }
  let gitDir: Promise<string> | undefined;
  const store = async (): Promise<string> =>
    (gitDir ??= run(root, 'jj', '--ignore-working-copy', 'git', 'root'));
  await forEachLimited(checkouts.keys(), WORKSPACE_LIMIT, async (index) => {
    const checkout = checkouts[index]!;
    const { path } = checkout;
    const marker = join(path, '.jj', 'repo');
    try {
      const owner = resolve(path, '.jj', readFileSync(marker, 'utf8').trim());
      if (owner !== join(root, '.jj', 'repo')) {
        checkouts[index] = { ...checkout, protection: 'broken' };

        return;
      }
      checkouts[index] = await inspectWorkspace(checkout, store);
    } catch (error) {
      const stale =
        error instanceof Error &&
        'stderr' in error &&
        /working copy is stale/i.test(String(error.stderr));
      checkouts[index] = {
        ...checkout,
        protection: stale ? 'stale' : 'broken',
      };
    }
  });

  return checkouts;
}

/**
 * verifies the working copy before trusting its parent commit
 * @param checkout registered workspace
 * @param store resolves the shared Git object store
 * @returns a clean parent or a protected checkout
 */
async function inspectWorkspace(
  checkout: Checkout,
  store: () => Promise<string>,
): Promise<Checkout> {
  const { path } = checkout;
  const colocated = existsSync(join(path, '.git'));
  if (colocated) {
    if (await isGitBusy(path)) {
      return { ...checkout, protection: 'busy' };
    }
    if (
      await run(
        path,
        'git',
        '--no-optional-locks',
        'diff',
        '--cached',
        '--name-only',
        '--no-ext-diff',
        '--ignore-submodules=none',
        '-z',
        'HEAD',
        '--',
      )
    ) {
      return { ...checkout, protection: 'staged' };
    }
  }
  // snapshot first because only an empty, single-parent working copy can represent its parent.
  const parent = await run(
    path,
    'jj',
    KEEP_STALE,
    'log',
    '--no-graph',
    '-r',
    '@',
    '-T',
    'if(empty && !conflict && !description, parents.map(|p| p.commit_id()).join(" "))',
  );

  if (!/^[a-f0-9]{40}$/.test(parent)) {
    return { ...checkout, protection: 'dirty' };
  }
  if (colocated && (await hasHiddenChanges(path))) {
    return { ...checkout, protection: 'hidden' };
  }
  if (await hasUntrackedFiles(path, await store(), parent)) {
    return { ...checkout, protection: 'untracked' };
  }

  return { ...checkout, tip: parent };
}
