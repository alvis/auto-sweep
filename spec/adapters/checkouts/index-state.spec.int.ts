import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { hasHiddenChanges } from '#adapters/checkouts/index-state';

import { createRepository } from '../../fixtures/repository';

describe('fn:hasHiddenChanges', () => {
  it.for(['--assume-unchanged', '--skip-worktree'])(
    'should find an edit that %s hides from Git',
    async (flag, context) => {
      const { root, git } = createRepository(context);
      git('update-index', flag, '.gitignore');

      expect(await hasHiddenChanges(root)).toBe(false);

      writeFileSync(join(root, '.gitignore'), 'edit');

      expect(git('status', '--porcelain')).toBe('');
      expect(await hasHiddenChanges(root)).toBe(true);
    },
  );

  it('should find a hidden deletion outside a sparse checkout', async (context) => {
    const { root, git } = createRepository(context);
    git('update-index', '--skip-worktree', '.gitignore');
    rmSync(join(root, '.gitignore'));

    expect(await hasHiddenChanges(root)).toBe(true);
  });

  it('should accept files that the sparse checkout leaves out', async (context) => {
    const { root, git } = createRepository(context);
    const file = join(root, 'excluded', 'private');
    mkdirSync(join(root, 'excluded'));
    writeFileSync(file, 'tracked');
    git('add', 'excluded');
    git('commit', '--message', 'add excluded file');
    git('sparse-checkout', 'set', '--cone', 'included');

    expect(existsSync(file)).toBe(false);
    expect(await hasHiddenChanges(root)).toBe(false);
  });
});
