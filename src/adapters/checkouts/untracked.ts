import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';

import { resolveExecutable } from '../host/process';

const execute = promisify(execFile);

/**
 * checks files jj declined to snapshot against the exact clean parent tree
 * @param path workspace directory, with or without a Git worktree
 * @param store owning Git directory
 * @param parent verified working-copy parent
 * @returns whether any non-ignored untracked path remains
 */
export async function hasUntrackedFiles(
  path: string,
  store: string,
  parent: string,
): Promise<boolean> {
  if (!isAbsolute(store)) {
    throw Error('Missing Git store');
  }
  // Never read or update the index of the owning checkout.
  const dir = await mkdtemp(join(tmpdir(), 'auto-sweep-index-'));
  try {
    const git = async (...args: string[]): Promise<string> => {
      const { stdout, stderr } = await execute(
        resolveExecutable('git'),
        ['--git-dir=' + store, '--work-tree=' + path, ...args],
        {
          cwd: path,
          env: {
            ...process.env,
            GIT_INDEX_FILE: join(dir, 'index'),
            GIT_TERMINAL_PROMPT: '0',
          },
          timeout: 60_000,
        },
      );
      // Git can warn about unreadable directories and still exit successfully.
      if (stderr) {
        throw Error('Incomplete file inspection');
      }

      return stdout;
    };
    await git('read-tree', parent);

    return !!(await git(
      'ls-files',
      '--others',
      '--exclude-standard',
      '--exclude=/.jj/',
      '-z',
    ));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
