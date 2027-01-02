import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { listWorkspaces } from '#adapters/checkouts/jj';

import { createRepository } from '../../fixtures/repository';

describe('fn:listWorkspaces', () => {
  it('should describe a clean workspace by its parent commit', async (context) => {
    const { dir, root, git, jj } = createRepository(context);
    const path = join(dir, 'topic');
    jj('git', 'init', '--colocate');
    jj('workspace', 'add', '--revision', 'main', path);
    writeFileSync(join(path, 'cache'), 'ignored');

    expect(await listWorkspaces(root)).toEqual([
      { root, path, workspace: 'topic', tip: git('rev-parse', 'main') },
    ]);
  });

  it('should tell apart each kind of work that removal would lose', async (context) => {
    const { dir, root, git, jj } = createRepository(context);
    jj('git', 'init', '--colocate');
    const add = (name: string, colocation = '--no-colocate'): string => {
      const path = join(dir, name);
      jj('workspace', 'add', colocation, '--revision', 'main', path);

      return path;
    };
    writeFileSync(join(add('edited'), 'notes'), 'unsaved');
    jj('-R', add('described'), 'describe', '--message', 'planned work');
    // jj leaves a file above its size limit out of the commit
    writeFileSync(join(add('oversized'), 'large'), Buffer.alloc(2_097_152));
    const staged = add('staged', '--colocate');
    writeFileSync(join(staged, '.gitignore'), 'edit');
    git('-C', staged, 'add', '.gitignore');
    writeFileSync(join(staged, '.gitignore'), 'cache\n');

    const checkouts = await listWorkspaces(root);

    expect(
      Object.fromEntries(
        checkouts.map(({ workspace, protection }) => [workspace, protection]),
      ),
    ).toEqual({
      edited: 'dirty',
      described: 'dirty',
      oversized: 'untracked',
      staged: 'staged',
    });
  });

  it('should report a stale workspace without rewriting its files', async (context) => {
    const { dir, root, jj } = createRepository(context);
    const path = join(dir, 'topic');
    jj('git', 'init', '--colocate');
    jj('workspace', 'add', '--no-colocate', '--revision', 'root()', path);
    jj('config', 'set', '--repo', 'snapshot.auto-update-stale', 'true');
    writeFileSync(join(path, 'notes'), 'unsaved');
    jj(
      '--ignore-working-copy',
      'rebase',
      '--revisions',
      'topic@',
      '--destination',
      'main',
    );

    expect(await listWorkspaces(root)).toMatchObject([{ protection: 'stale' }]);
    expect(existsSync(join(path, 'notes'))).toBe(true);
    expect(existsSync(join(path, '.gitignore'))).toBe(false);
  });

  it('should skip a workspace whose folder is already gone', async (context) => {
    const { dir, root, jj } = createRepository(context);
    const path = join(dir, 'topic');
    jj('git', 'init', '--colocate');
    jj('workspace', 'add', '--no-colocate', path);
    rmSync(path, { recursive: true });

    expect(await listWorkspaces(root)).toEqual([]);
  });
});
