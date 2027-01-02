import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { findRepositories, readOrigin } from '#adapters/repositories';

import { createRun, createSandbox } from '../fixtures/checkouts';

import type { run } from '#adapters/host/process';

const host = vi.hoisted(() => ({ run: vi.fn<typeof run>() }));

vi.mock(
  '#adapters/host/process',
  () => host satisfies Partial<typeof import('#adapters/host/process')>,
);

describe('fn:findRepositories', () => {
  it('should yield owning repositories and stop at every checkout boundary', async (context) => {
    const dir = createSandbox(context);
    const git = join(dir, 'git');
    const jj = join(dir, 'nested', 'jj');
    const worktree = join(dir, 'worktree');
    const workspace = join(dir, 'workspace');
    mkdirSync(join(git, '.git'), { recursive: true });
    mkdirSync(join(git, 'inner', '.git'), { recursive: true });
    mkdirSync(join(jj, '.jj', 'repo'), { recursive: true });
    mkdirSync(join(worktree, 'inner', '.git'), { recursive: true });
    writeFileSync(join(worktree, '.git'), 'gitdir: elsewhere');
    mkdirSync(join(workspace, '.jj'), { recursive: true });
    mkdirSync(join(workspace, '.git'));
    writeFileSync(join(workspace, '.jj', 'repo'), 'elsewhere');
    mkdirSync(join(dir, 'empty', '.jj'), { recursive: true });
    mkdirSync(join(dir, 'node_modules', 'dependency', '.git'), {
      recursive: true,
    });
    writeFileSync(join(dir, 'file'), '');

    expect(await Array.fromAsync(findRepositories(dir))).toStrictEqual([
      git,
      jj,
    ]);
  });

  it('should stop searching once shutdown is requested', async (context) => {
    const dir = createSandbox(context);
    mkdirSync(join(dir, '.git'));

    expect(
      await Array.fromAsync(findRepositories(dir, () => true)),
    ).toStrictEqual([]);
  });

  it('should fail when the configured directory is missing', async (context) => {
    const dir = join(createSandbox(context), 'gone');

    await expect(Array.fromAsync(findRepositories(dir))).rejects.toThrow(Error);
  });

  it('should skip a folder that disappears during the search', async (context) => {
    const dir = createSandbox(context);
    mkdirSync(join(dir, 'a'));
    mkdirSync(join(dir, 'b', '.git'), { recursive: true });
    const stopped = vi
      .fn(() => false)
      .mockImplementationOnce(() => false)
      .mockImplementationOnce(() => {
        rmSync(join(dir, 'a'), { recursive: true });

        return false;
      });

    expect(await Array.fromAsync(findRepositories(dir, stopped))).toStrictEqual(
      [join(dir, 'b')],
    );
  });

  it('should report a folder that cannot be listed', async (context) => {
    const dir = createSandbox(context);
    mkdirSync(join(dir, 'a'));
    const stopped = vi
      .fn(() => false)
      .mockImplementationOnce(() => false)
      .mockImplementationOnce(() => {
        rmSync(join(dir, 'a'), { recursive: true });
        writeFileSync(join(dir, 'a'), '');

        return false;
      });

    await expect(
      Array.fromAsync(findRepositories(dir, stopped)),
    ).rejects.toThrow(Error);
  });
});

describe('fn:readOrigin', () => {
  it.for([
    'https://github.com/demo/repo',
    'https://github.com/demo/repo.git/',
    'git@github.com:demo/repo.git',
    'ssh://git@github.com/demo/repo',
  ])('should read the repository from %s', async (origin, context) => {
    const root = createSandbox(context);
    mkdirSync(join(root, '.git'));
    host.run.mockImplementation(createRun({ origin }));

    expect(await readOrigin(root)).toBe('demo/repo');
  });

  it.for([
    'https://github.com.example.org/demo/repo',
    'https://example.org/github.com/demo/repo',
    'git@gitlab.com:demo/repo.git',
    'https://github.com/demo/repo/tree/main',
  ])('should not claim %s as a GitHub repository', async (origin, context) => {
    const root = createSandbox(context);
    mkdirSync(join(root, '.git'));
    host.run.mockImplementation(createRun({ origin }));

    expect(await readOrigin(root)).toBeUndefined();
  });

  it('should report no origin when Git has no such remote', async (context) => {
    const root = createSandbox(context);
    mkdirSync(join(root, '.git'));
    const origin = Object.assign(new Error('No such remote'), { code: 2 });
    host.run.mockImplementation(createRun({ origin }));

    expect(await readOrigin(root)).toBeUndefined();
  });

  it('should surface any other Git failure', async (context) => {
    const root = createSandbox(context);
    mkdirSync(join(root, '.git'));
    const origin = Object.assign(new Error('not a repository'), { code: 128 });
    host.run.mockImplementation(createRun({ origin }));

    await expect(readOrigin(root)).rejects.toBe(origin);
  });

  it.for([
    [
      'demo/repo',
      'fork git@github.com:me/repo.git\norigin git@github.com:demo/repo.git',
    ],
    [undefined, 'fork git@github.com:me/repo.git'],
  ])(
    'should read %s from the jj remotes of a repository without Git metadata',
    async ([expected, remotes], context) => {
      const root = createSandbox(context);
      host.run.mockImplementation(createRun({ remotes: remotes! }));

      expect(await readOrigin(root)).toBe(expected);
    },
  );
});
