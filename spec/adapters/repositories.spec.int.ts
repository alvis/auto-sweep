import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { findRepositories, readOrigin } from '#adapters/repositories';

import { createRepository } from '../fixtures/repository';

describe('fn:findRepositories', () => {
  it('should find the owning repository once and leave its checkouts and broken links alone', async (context) => {
    const { dir, root, git, jj } = createRepository(context);
    git('worktree', 'add', '-b', 'topic', join(dir, 'topic'));
    jj('git', 'init', '--colocate');
    jj('workspace', 'add', join(dir, 'workspace'));
    const orphan = join(dir, 'orphan', '.jj');
    mkdirSync(orphan, { recursive: true });
    writeFileSync(join(orphan, 'repo'), '../../old/.jj/repo');

    expect(await Array.fromAsync(findRepositories(dir))).toEqual([root]);
  });
});

describe('fn:readOrigin', () => {
  it('should read the origin that Git stores, or its absence', async (context) => {
    const { root, git } = createRepository(context);

    expect(await readOrigin(root)).toBe('demo/repo');

    git('remote', 'remove', 'origin');

    expect(await readOrigin(root)).toBeUndefined();
  });

  it('should ask jj for the origin of a repository without a Git directory', async (context) => {
    const { dir, root, jj } = createRepository(context);
    const clone = join(dir, 'clone');
    jj('git', 'clone', '--no-colocate', root, clone);
    jj(
      '-R',
      clone,
      'git',
      'remote',
      'set-url',
      'origin',
      'https://github.com/demo/clone',
    );

    expect(await readOrigin(clone)).toBe('demo/clone');
  });
});
