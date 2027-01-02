import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { listCheckouts, removeCheckout } from '#adapters/checkouts';

import {
  addWorkspace,
  addWorktree,
  createRun,
  createSandbox,
  listPorcelain,
  listRecords,
  TIP,
} from '../fixtures/checkouts';

import type { TestContext } from 'vitest';

import type { runToCompletion, run } from '#adapters/host/process';
import type { Checkout } from '#domain/checkout';

const host = vi.hoisted(() => ({
  run: vi.fn<typeof run>(),
  runToCompletion: vi.fn<typeof runToCompletion>(),
  resolveExecutable: (command: string): string => command,
}));

vi.mock(
  '#adapters/host/process',
  () => host satisfies Partial<typeof import('#adapters/host/process')>,
);
// jj workspaces list untracked files through a temporary index
vi.mock('node:child_process', () => ({
  execFile: Object.assign(() => undefined, {
    [Symbol.for('nodejs.util.promisify.custom')]: async () => ({
      stdout: '',
      stderr: '',
    }),
  }),
}));

const REPOSITORY = 'demo/repo';

/**
 * creates a repository with one finished Git worktree
 * @param context active test
 * @returns the verified checkout and the porcelain record that produced it
 */
function setupWorktree(context: TestContext): {
  checkout: Checkout;
  record: string[];
} {
  const root = createSandbox(context);
  mkdirSync(join(root, '.git'));
  const path = addWorktree(join(createSandbox(context), 'topic'));
  const record = ['worktree ' + path, 'HEAD ' + TIP, 'branch refs/heads/topic'];
  host.run.mockImplementation(
    createRun({ worktrees: listPorcelain(root, record) }),
  );

  return { checkout: { root, path, tip: TIP, branch: 'topic' }, record };
}

/**
 * creates a repository with one finished jj workspace
 * @param context active test
 * @returns the verified checkout
 */
function setupWorkspace(context: TestContext): Checkout {
  const root = createSandbox(context);
  const path = addWorkspace(root, join(createSandbox(context), 'topic'));
  host.run.mockImplementation(
    createRun({ workspaces: listRecords(['topic', path]) }),
  );

  return { root, path, tip: TIP, workspace: 'topic' };
}

describe('fn:listCheckouts', () => {
  it('should collect both Git worktrees and jj workspaces', async (context) => {
    const root = createSandbox(context);
    mkdirSync(join(root, '.git'));
    const dir = createSandbox(context);
    const worktree = addWorktree(join(dir, 'worktree'));
    const workspace = addWorkspace(root, join(dir, 'workspace'));
    host.run.mockImplementation(
      createRun({
        worktrees: listPorcelain(root, ['worktree ' + worktree, 'HEAD ' + TIP]),
        workspaces: listRecords(['topic', workspace]),
      }),
    );

    expect(await listCheckouts(root)).toStrictEqual([
      { root, path: worktree, branch: undefined, tip: TIP },
      { root, path: workspace, workspace: 'topic', tip: TIP },
    ]);
  });

  it('should find nothing outside a repository', async (context) => {
    expect(await listCheckouts(createSandbox(context))).toStrictEqual([]);
  });
});

describe('fn:removeCheckout', () => {
  it('should remove a still-finished worktree exactly once', async (context) => {
    const { checkout } = setupWorktree(context);
    const params = { checkout, repository: REPOSITORY, allowed: () => true };
    host.runToCompletion.mockImplementation(async () =>
      rmSync(checkout.path, { recursive: true }),
    );

    expect(await removeCheckout(params)).toBe(true);
    expect(await removeCheckout(params)).toBe(false);
    // no force flag, so git keeps its own last line of defence
    expect(host.runToCompletion.mock.calls).toEqual([
      [checkout.root, 'git', 'worktree', 'remove', '--', checkout.path],
    ]);
  });

  it('should remove a jj workspace without refreshing a stale primary', async (context) => {
    const checkout = setupWorkspace(context);
    host.runToCompletion.mockImplementation(async () =>
      rmSync(checkout.path, { recursive: true }),
    );

    expect(
      await removeCheckout({
        checkout,
        repository: REPOSITORY,
        allowed: () => true,
      }),
    ).toBe(true);
    expect(host.runToCompletion.mock.calls).toEqual([
      [
        checkout.root,
        'jj',
        '--config=snapshot.auto-update-stale=false',
        '-R',
        checkout.path,
        'workspace',
        'remove',
        '--',
        'topic',
      ],
    ]);
  });

  it('should report failure when the directory survives the command', async (context) => {
    const { checkout } = setupWorktree(context);

    expect(
      await removeCheckout({
        checkout,
        repository: REPOSITORY,
        allowed: () => true,
      }),
    ).toBe(false);
  });

  it('should surface a removal the tool refused', async (context) => {
    const { checkout } = setupWorktree(context);
    host.runToCompletion.mockRejectedValue(new Error('contains changes'));

    await expect(
      removeCheckout({
        checkout,
        repository: REPOSITORY,
        allowed: () => true,
      }),
    ).rejects.toThrow(Error);
  });

  it.for([
    ['was protected at discovery', { protection: 'dirty' }, REPOSITORY, true],
    ['now belongs to another origin', {}, 'demo/other', true],
    ['moved to another commit', { tip: 'b'.repeat(40) }, REPOSITORY, true],
    ['switched branch', { branch: 'other' }, REPOSITORY, true],
    ['became a different kind', { workspace: 'topic' }, REPOSITORY, true],
    ['was verified at another path', { path: 'gone' }, REPOSITORY, true],
    ['is paused at the last moment', {}, REPOSITORY, false],
  ] as const)(
    'should keep a checkout that %s',
    async ([, change, repository, allowed], context) => {
      const { checkout } = setupWorktree(context);

      expect(
        await removeCheckout({
          checkout: { ...checkout, ...change },
          repository,
          allowed: () => allowed,
        }),
      ).toBe(false);
      expect(host.runToCompletion).not.toHaveBeenCalled();
    },
  );

  it('should keep a worktree that gained protection after discovery', async (context) => {
    const { checkout, record } = setupWorktree(context);
    host.run.mockImplementation(
      createRun({
        worktrees: listPorcelain(checkout.root, [...record, 'locked']),
      }),
    );

    expect(
      await removeCheckout({
        checkout,
        repository: REPOSITORY,
        allowed: () => true,
      }),
    ).toBe(false);
    expect(host.runToCompletion).not.toHaveBeenCalled();
  });
});
