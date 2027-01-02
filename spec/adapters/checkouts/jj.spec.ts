import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { listWorkspaces } from '#adapters/checkouts/jj';

import {
  addWorkspace,
  createRun,
  createSandbox,
  listRecords,
  TIP,
} from '../../fixtures/checkouts';

import type { hasUntrackedFiles } from '#adapters/checkouts/untracked';
import type { run } from '#adapters/host/process';

const host = vi.hoisted(() => ({ run: vi.fn<typeof run>() }));
const untracked = vi.hoisted(() => ({
  hasUntrackedFiles: vi.fn<typeof hasUntrackedFiles>(async () => false),
}));

vi.mock(
  '#adapters/host/process',
  () => host satisfies Partial<typeof import('#adapters/host/process')>,
);
vi.mock(
  '#adapters/checkouts/untracked',
  () =>
    untracked satisfies Partial<typeof import('#adapters/checkouts/untracked')>,
);

describe('fn:listWorkspaces', () => {
  it('should report the verified parent of a clean workspace', async (context) => {
    const root = createSandbox(context);
    const path = addWorkspace(root, join(createSandbox(context), 'topic'));
    host.run.mockImplementation(
      createRun({ workspaces: listRecords(['topic', path]) }),
    );

    expect(await listWorkspaces(root)).toStrictEqual([
      { root, path, workspace: 'topic', tip: TIP },
    ]);
  });

  it.for([
    ['empty when jj reports changes', ''],
    ['a merge of two parents', `${TIP} ${TIP}`],
    ['not a commit id', 'abc123'],
  ])(
    'should keep a dirty workspace whose parent is %s',
    async ([, parent], context) => {
      const root = createSandbox(context);
      const path = addWorkspace(root, join(createSandbox(context), 'topic'));
      host.run.mockImplementation(
        createRun({ workspaces: listRecords(['topic', path]), parent }),
      );

      expect(await listWorkspaces(root)).toStrictEqual([
        { root, path, workspace: 'topic', tip: '', protection: 'dirty' },
      ]);
    },
  );

  it('should keep a workspace holding files jj did not snapshot', async (context) => {
    const root = createSandbox(context);
    const path = addWorkspace(root, join(createSandbox(context), 'topic'));
    host.run.mockImplementation(
      createRun({ workspaces: listRecords(['topic', path]) }),
    );
    untracked.hasUntrackedFiles.mockResolvedValue(true);

    expect(await listWorkspaces(root)).toStrictEqual([
      { root, path, workspace: 'topic', tip: '', protection: 'untracked' },
    ]);
  });

  it.for([
    ['stale', { stderr: 'Error: The working copy is stale' }],
    ['broken', { stderr: 'Error: corrupt operation log' }],
    ['broken', {}],
  ] as const)(
    'should keep a %s workspace when jj fails with %j',
    async ([protection, details], context) => {
      const root = createSandbox(context);
      const path = addWorkspace(root, join(createSandbox(context), 'topic'));
      host.run.mockImplementation(
        createRun({
          workspaces: listRecords(['topic', path]),
          parent: Object.assign(new Error('Command failed'), details),
        }),
      );

      expect(await listWorkspaces(root)).toStrictEqual([
        { root, path, workspace: 'topic', tip: '', protection },
      ]);
    },
  );

  it('should keep a workspace that belongs to another repository', async (context) => {
    const root = createSandbox(context);
    const path = addWorkspace(root, join(createSandbox(context), 'topic'));
    writeFileSync(join(path, '.jj', 'repo'), join(path, 'elsewhere'));
    host.run.mockImplementation(
      createRun({ workspaces: listRecords(['topic', path]) }),
    );

    expect(await listWorkspaces(root)).toStrictEqual([
      { root, path, workspace: 'topic', tip: '', protection: 'broken' },
    ]);
  });

  it.for([
    ['busy', {}, true],
    ['staged', { staged: 'file\0' }, false],
    ['hidden', { index: 'h malformed' }, false],
  ] as const)(
    'should keep a %s colocated workspace',
    async ([protection, replies, locked], context) => {
      const root = createSandbox(context);
      const path = addWorkspace(root, join(createSandbox(context), 'topic'));
      writeFileSync(join(path, '.git'), 'gitdir: elsewhere\n');
      const gitDir = createSandbox(context);
      if (locked) {
        writeFileSync(join(gitDir, 'index.lock'), '');
      }
      host.run.mockImplementation(
        createRun({
          workspaces: listRecords(['topic', path]),
          gitDir,
          ...replies,
        }),
      );

      expect(await listWorkspaces(root)).toStrictEqual([
        { root, path, workspace: 'topic', tip: '', protection },
      ]);
    },
  );

  it('should report a clean colocated workspace without protection', async (context) => {
    const root = createSandbox(context);
    const path = addWorkspace(root, join(createSandbox(context), 'topic'));
    writeFileSync(join(path, '.git'), 'gitdir: elsewhere\n');
    host.run.mockImplementation(
      createRun({ workspaces: listRecords(['topic', path]) }),
    );

    expect(await listWorkspaces(root)).toStrictEqual([
      { root, path, workspace: 'topic', tip: TIP },
    ]);
  });

  it('should leave alone entries that are not removable workspaces', async (context) => {
    const root = createSandbox(context);
    const dir = createSandbox(context);
    const primary = join(dir, 'primary');
    mkdirSync(join(primary, '.jj', 'repo'), { recursive: true });
    const forgotten = addWorkspace(root, join(dir, 'forgotten'));
    rmSync(join(forgotten, '.jj'), { recursive: true });
    const unnamed = addWorkspace(root, join(dir, 'unnamed'));
    host.run.mockImplementation(
      createRun({
        workspaces: listRecords(
          ['', unnamed],
          ['empty', ''],
          ['default', root],
          ['gone', join(dir, 'gone')],
          ['primary', primary],
          ['forgotten', forgotten],
        ),
      }),
    );

    expect(await listWorkspaces(root)).toStrictEqual([]);
  });

  it('should restrict the listing to the requested workspace', async (context) => {
    const root = createSandbox(context);
    const dir = createSandbox(context);
    const other = addWorkspace(root, join(dir, 'other'));
    const path = addWorkspace(root, join(dir, 'topic'));
    host.run.mockImplementation(
      createRun({
        workspaces: listRecords(['other', other], ['topic', path]),
      }),
    );

    expect(await listWorkspaces(root, path)).toStrictEqual([
      { root, path, workspace: 'topic', tip: TIP },
    ]);
  });

  it('should check every workspace against the one shared store', async (context) => {
    const root = createSandbox(context);
    const dir = createSandbox(context);
    const store = join(dir, 'store');
    const entries = ['a', 'b', 'c', 'd'].map((name): [string, string] => [
      name,
      addWorkspace(root, join(dir, name)),
    ]);
    host.run.mockImplementation(
      createRun({ workspaces: listRecords(...entries), store }),
    );
    untracked.hasUntrackedFiles.mockImplementation(
      async (_, gitDir) => gitDir !== store,
    );

    expect(await listWorkspaces(root)).toStrictEqual(
      entries.map(([workspace, path]) => ({
        root,
        path,
        workspace,
        tip: TIP,
      })),
    );
  });
});
