import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { listCheckouts, removeCheckout } from '#adapters/checkouts';

import { createRepository } from '../fixtures/repository';

const repository = 'demo/repo';
const allowed = (): boolean => true;

describe('fn:removeCheckout', () => {
  it('should remove a Git worktree with its ignored files and registration', async (context) => {
    const { dir, root, git } = createRepository(context);
    const path = join(dir, 'topic');
    git('worktree', 'add', '-b', 'topic', path);
    writeFileSync(join(path, 'cache'), 'ignored');
    const [checkout] = await listCheckouts(root);

    expect(
      await removeCheckout({ checkout: checkout!, repository, allowed }),
    ).toBe(true);
    expect(existsSync(path)).toBe(false);
    expect(git('worktree', 'list', '--porcelain')).not.toContain('topic');
    expect(existsSync(join(root, '.gitignore'))).toBe(true);
  });

  it('should remove a jj workspace although its primary checkout is stale', async (context) => {
    const { dir, root, jj } = createRepository(context);
    const path = join(dir, 'topic');
    jj('git', 'init', '--colocate');
    jj('workspace', 'add', '--revision', 'main', path);
    jj(
      '-R',
      path,
      'rebase',
      '--revisions',
      'default@',
      '--destination',
      'root()',
    );
    expect(() => jj('status')).toThrow(/stale/);
    const [checkout] = await listCheckouts(root);

    expect(
      await removeCheckout({ checkout: checkout!, repository, allowed }),
    ).toBe(true);
    expect(existsSync(path)).toBe(false);
    expect(jj('--ignore-working-copy', 'workspace', 'list')).not.toContain(
      'topic',
    );
    expect(() => jj('status')).toThrow(/stale/);
  });

  it('should keep a checkout that changed after it was listed', async (context) => {
    const { dir, root, git } = createRepository(context);
    const path = join(dir, 'topic');
    git('worktree', 'add', '-b', 'topic', path);
    const [checkout] = await listCheckouts(root);
    writeFileSync(join(path, 'notes'), 'unsaved');

    expect(
      await removeCheckout({ checkout: checkout!, repository, allowed }),
    ).toBe(false);
    expect(existsSync(join(path, 'notes'))).toBe(true);
  });

  it('should keep every checkout once the origin points elsewhere', async (context) => {
    const { dir, root, git } = createRepository(context);
    const path = join(dir, 'topic');
    git('worktree', 'add', '-b', 'topic', path);
    const [checkout] = await listCheckouts(root);
    git('remote', 'set-url', 'origin', 'git@github.com:demo/other.git');

    expect(
      await removeCheckout({ checkout: checkout!, repository, allowed }),
    ).toBe(false);
    expect(existsSync(path)).toBe(true);
  });
});
