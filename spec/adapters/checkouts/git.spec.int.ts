import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { listWorktrees } from '#adapters/checkouts/git';

import { createRepository } from '../../fixtures/repository';

describe('fn:listWorktrees', () => {
  it('should describe a clean worktree but never the primary checkout', async (context) => {
    const { dir, root, git } = createRepository(context);
    const path = join(dir, 'topic');
    git('worktree', 'add', '-b', 'topic', path);
    writeFileSync(join(path, 'cache'), 'ignored');

    expect(await listWorktrees(root)).toEqual([
      { root, path, branch: 'topic', tip: git('rev-parse', 'HEAD') },
    ]);
  });

  it('should tell apart each kind of work that removal would lose', async (context) => {
    const { dir, root, git } = createRepository(context);
    const add = (name: string): string => {
      const path = join(dir, name);
      git('worktree', 'add', '-b', name, path);

      return path;
    };
    git('worktree', 'lock', add('locked'));
    writeFileSync(join(add('untracked'), 'notes'), 'unsaved');
    writeFileSync(join(add('edited'), '.gitignore'), 'edit');
    const hidden = add('hidden');
    git('-C', hidden, 'update-index', '--assume-unchanged', '.gitignore');
    writeFileSync(join(hidden, '.gitignore'), 'edit');
    const reverting = add('reverting');
    git('-C', reverting, 'commit', '--allow-empty', '--message', 'topic');
    git('-C', reverting, 'revert', '--no-commit', 'HEAD^');
    const link = join(add('broken'), '.git');
    // Git hides this file on Windows, which refuses to overwrite a hidden file
    rmSync(link);
    writeFileSync(link, 'gitdir: /missing/repo.git\n');

    const checkouts = await listWorktrees(root);

    expect(
      Object.fromEntries(
        checkouts.map(({ branch, protection }) => [branch, protection]),
      ),
    ).toEqual({
      locked: 'locked',
      untracked: 'dirty',
      edited: 'dirty',
      hidden: 'hidden',
      reverting: 'busy',
      broken: 'broken',
    });
  });

  it('should see untracked files that the Git configuration hides', async (context) => {
    const { dir, root, git } = createRepository(context);
    const path = join(dir, 'topic');
    git('worktree', 'add', '-b', 'topic', path);
    git('config', 'status.showUntrackedFiles', 'no');
    writeFileSync(join(path, 'notes'), 'unsaved');

    expect(await listWorktrees(root)).toMatchObject([{ protection: 'dirty' }]);
  });

  it('should skip a worktree whose folder is already gone', async (context) => {
    const { dir, root, git } = createRepository(context);
    const path = join(dir, 'topic');
    git('worktree', 'add', '-b', 'topic', path);
    rmSync(path, { recursive: true });

    expect(await listWorktrees(root)).toEqual([]);
  });
});
