import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { isGitBusy, isSafePath } from '#adapters/checkouts/safety';

import { createRun, createSandbox } from '../../fixtures/checkouts';

import type { run } from '#adapters/host/process';

const host = vi.hoisted(() => ({ run: vi.fn<typeof run>() }));

vi.mock(
  '#adapters/host/process',
  () => host satisfies Partial<typeof import('#adapters/host/process')>,
);

describe('fn:isSafePath', () => {
  it('should accept a separate directory, including one sharing a name prefix', (context) => {
    const dir = createSandbox(context);
    const path = join(dir, 'app');
    mkdirSync(path);

    expect(isSafePath(path, join(dir, 'app-main'))).toBe(true);
  });

  it('should reject a directory that no longer exists', (context) => {
    const dir = createSandbox(context);

    expect(isSafePath(join(dir, 'gone'), join(dir, 'repo'))).toBe(false);
  });

  it('should reject a path reached through a link', (context) => {
    const dir = createSandbox(context);
    const target = join(dir, 'target');
    const link = join(dir, 'link');
    mkdirSync(target);
    // a junction needs no extra privilege on windows
    symlinkSync(target, link, 'junction');

    expect(isSafePath(link, join(dir, 'repo'))).toBe(false);
  });

  it('should reject the repository and any directory containing it', (context) => {
    const dir = createSandbox(context);
    const root = join(dir, 'outer', 'repo');
    mkdirSync(root, { recursive: true });

    expect(isSafePath(root, root)).toBe(false);
    expect(isSafePath(join(dir, 'outer'), root)).toBe(false);
  });

  it('should reject the working directory and any directory containing it', (context) => {
    const root = join(createSandbox(context), 'repo');

    expect(isSafePath(process.cwd(), root)).toBe(false);
    expect(isSafePath(dirname(process.cwd()), root)).toBe(false);
  });
});

describe('fn:isGitBusy', () => {
  it.for([
    'locked',
    'MERGE_HEAD',
    'REVERT_HEAD',
    'CHERRY_PICK_HEAD',
    'rebase-apply',
    'rebase-merge',
    'sequencer',
    'BISECT_LOG',
    'index.lock',
  ])('should wait while %s exists', async (marker, context) => {
    const dir = createSandbox(context);
    writeFileSync(join(dir, marker), '');
    host.run.mockImplementation(createRun({ gitDir: dir }));

    expect(await isGitBusy(dir)).toBe(true);
  });

  it('should report an idle Git directory as free', async (context) => {
    const dir = createSandbox(context);
    writeFileSync(join(dir, 'HEAD'), '');
    host.run.mockImplementation(createRun({ gitDir: dir }));

    expect(await isGitBusy(dir)).toBe(false);
  });
});
