import { existsSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';

import { run } from '../host/process';

/**
 * protects the repository, working directory and indirect paths
 * @param path candidate checkout
 * @param root repository directory
 * @returns whether the directory can be considered
 */
export function isSafePath(path: string, root: string): boolean {
  return (
    existsSync(path) &&
    realpathSync(path) === path &&
    [root, process.cwd()].every(
      (directory) => !(directory === path || directory.startsWith(path + sep)),
    )
  );
}

/**
 * detects locks and unfinished Git operations in either checkout format
 * @param path checkout directory
 * @returns whether cleanup must wait
 */
export async function isGitBusy(path: string): Promise<boolean> {
  const dir = await run(path, 'git', 'rev-parse', '--absolute-git-dir');

  return [
    'locked',
    'MERGE_HEAD',
    'REVERT_HEAD',
    'CHERRY_PICK_HEAD',
    'rebase-apply',
    'rebase-merge',
    'sequencer',
    'BISECT_LOG',
    'index.lock',
  ].some((marker) => existsSync(join(dir, marker)));
}
