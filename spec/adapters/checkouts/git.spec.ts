import { mkdirSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { listWorktrees } from '#adapters/checkouts/git';

import {
  addWorktree,
  createRun,
  createSandbox,
  listPorcelain,
  TIP,
} from '../../fixtures/checkouts';

import type { run } from '#adapters/host/process';

const host = vi.hoisted(() => ({ run: vi.fn<typeof run>() }));

vi.mock(
  '#adapters/host/process',
  () => host satisfies Partial<typeof import('#adapters/host/process')>,
);

describe('fn:listWorktrees', () => {
  it('should report a clean linked worktree without protection', async (context) => {
    const root = createSandbox(context);
    const path = addWorktree(join(createSandbox(context), 'topic'));
    // git prints forward slashes on every platform
    const entry = 'worktree ' + path.split(sep).join('/');
    host.run.mockImplementation(
      createRun({
        worktrees: listPorcelain(root, [
          entry,
          'HEAD ' + TIP,
          'branch refs/heads/feat/topic',
        ]),
      }),
    );

    expect(await listWorktrees(root)).toStrictEqual([
      { root, path, branch: 'feat/topic', tip: TIP },
    ]);
  });

  it.for([
    ['locked', ['locked'], {}],
    ['locked', ['locked on a removable drive'], {}],
    ['changed', [], { head: 'b'.repeat(40) }],
    ['dirty', [], { status: '?? notes' }],
    ['dirty', [], { status: ' M file' }],
    ['hidden', [], { index: 'h malformed' }],
    ['broken', [], { status: new Error('unreadable') }],
  ] as const)(
    'should keep a %s worktree (%j %j)',
    async ([protection, fields, replies], context) => {
      const root = createSandbox(context);
      const path = addWorktree(join(createSandbox(context), 'topic'));
      const record = ['worktree ' + path, 'HEAD ' + TIP, ...fields];
      host.run.mockImplementation(
        createRun({ worktrees: listPorcelain(root, record), ...replies }),
      );

      expect(await listWorktrees(root)).toStrictEqual([
        { root, path, branch: undefined, tip: TIP, protection },
      ]);
    },
  );

  it('should keep a worktree with an unfinished operation', async (context) => {
    const root = createSandbox(context);
    const path = addWorktree(join(createSandbox(context), 'topic'));
    const gitDir = createSandbox(context);
    writeFileSync(join(gitDir, 'MERGE_HEAD'), TIP);
    const record = ['worktree ' + path, 'HEAD ' + TIP];
    host.run.mockImplementation(
      createRun({ worktrees: listPorcelain(root, record), gitDir }),
    );

    expect(await listWorktrees(root)).toStrictEqual([
      { root, path, branch: undefined, tip: TIP, protection: 'busy' },
    ]);
  });

  it('should ignore records without a usable checkout', async (context) => {
    const root = createSandbox(context);
    const path = addWorktree(join(createSandbox(context), 'topic'));
    const entry = 'worktree ' + path;
    const head = 'HEAD ' + TIP;
    host.run.mockImplementation(
      createRun({
        worktrees: listPorcelain(
          root,
          ['worktree ', head],
          [entry],
          [entry, head, 'prunable gitdir file points elsewhere'],
          [entry, 'bare', head],
        ),
      }),
    );

    expect(await listWorktrees(root)).toStrictEqual([]);
  });

  it('should leave alone directories that are not removable Git worktrees', async (context) => {
    const root = createSandbox(context);
    const dir = createSandbox(context);
    const colocated = addWorktree(join(dir, 'colocated'));
    mkdirSync(join(colocated, '.jj'));
    const primary = join(dir, 'primary');
    mkdirSync(join(primary, '.git'), { recursive: true });
    const unlinked = join(dir, 'unlinked');
    mkdirSync(unlinked);
    const paths = [colocated, primary, unlinked, join(dir, 'gone')];
    host.run.mockImplementation(
      createRun({
        worktrees: listPorcelain(
          root,
          ...paths.map((path) => ['worktree ' + path, 'HEAD ' + TIP]),
        ),
      }),
    );

    expect(await listWorktrees(root)).toStrictEqual([]);
  });

  it('should leave alone the worktree that the command runs from', async (context) => {
    const root = createSandbox(context);
    const path = addWorktree(join(createSandbox(context), 'topic'));
    vi.spyOn(process, 'cwd').mockReturnValue(join(path, 'src'));
    host.run.mockImplementation(
      createRun({
        worktrees: listPorcelain(root, ['worktree ' + path, 'HEAD ' + TIP]),
      }),
    );

    expect(await listWorktrees(root)).toStrictEqual([]);
  });

  it('should restrict the listing to the requested worktree', async (context) => {
    const root = createSandbox(context);
    const dir = createSandbox(context);
    const other = addWorktree(join(dir, 'other'));
    const path = addWorktree(join(dir, 'topic'));
    host.run.mockImplementation(
      createRun({
        worktrees: listPorcelain(
          root,
          ['worktree ' + other, 'HEAD ' + TIP],
          ['worktree ' + path, 'HEAD ' + TIP],
        ),
      }),
    );

    expect(await listWorktrees(root, path)).toStrictEqual([
      { root, path, branch: undefined, tip: TIP },
    ]);
  });
});
