import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { describe, expect, it } from 'vitest';

import { CLI, createFixture } from './fixtures/repository';

describe('auto-sweep', () => {
  it('should protect Git locks, untracked changes and new commits, then remove ignored files', (t) => {
    const { path, git, clean, root } = createFixture(t);
    git('worktree', 'add', '-b', 'topic', path);
    writeFileSync(join(path, 'cache'), 'ignored');
    const output = clean('--dry-run');
    const records = output.split('\n').map((line) => JSON.parse(line));
    expect(records.map((record) => record.event)).toStrictEqual([
      'watch.started',
      'checkout.would_remove',
      'scan.finished',
      'watch.stopped',
    ]);
    expect(records[1].path).toBe(path);
    expect(records[1].v).toBe(1);
    expect(
      clean('--dry-run', '--jsonl')
        .split('\n')
        .map((line) => JSON.parse(line))[1].event,
    ).toBe('checkout.would_remove');
    expect(existsSync(path)).toBe(true);
    git('worktree', 'lock', path);
    expect(clean()).toMatch(/LOCKED/);
    git('worktree', 'unlock', path);
    writeFileSync(join(path, 'new'), 'unsaved');
    expect(clean()).toMatch(/PROTECTED/);
    rmSync(join(path, 'new'));
    git('-C', path, 'commit', '--allow-empty', '-m', 'unpublished');
    expect(clean()).not.toMatch(/checkout\.removed/);
    git('-C', path, 'reset', '--soft', 'HEAD^');
    expect(clean()).toMatch(/checkout\.removed/);
    expect(existsSync(path)).toBe(false);
    expect(existsSync(root)).toBe(true);
    expect(clean()).not.toMatch(/checkout\.removed/);
  });
  it('should protect jj local changes and remove the entire clean workspace', (t) => {
    const { run, root, path, clean, git } = createFixture(t);
    run('jj', 'git', 'init', '--colocate', root);
    run('jj', '-R', root, 'workspace', 'add', path, '-r', '@-');
    git('worktree', 'lock', path);
    expect(clean()).not.toMatch(/checkout\.removed/);
    git('worktree', 'unlock', path);
    writeFileSync(join(path, 'cache'), 'ignored');
    writeFileSync(join(path, 'new'), 'unsaved');
    expect(clean()).not.toMatch(/checkout\.removed/);
    rmSync(join(path, 'new'));
    expect(clean()).toMatch(/checkout\.removed/);
    expect(existsSync(path)).toBe(false);
    expect(existsSync(root)).toBe(true);
  });
  it('should verify the remote state on a live notification', async (t) => {
    const { path, git, state, env, dir } = createFixture(t);
    git('worktree', 'add', '-b', 'topic', path);
    state(true);
    const child = spawn(process.execPath, [CLI, 'watch'], { cwd: dir, env });
    try {
      for (let i = 0; i < 100 && existsSync(path); i++) {
        await delay(100);
      }
      expect(existsSync(join(dir, 'attached'))).toBe(true);
      expect(existsSync(path)).toBe(false);
    } finally {
      child.kill();
    }
  });

  it('should scan multiple parent directories and verify direct ancestry', (t) => {
    const { dir, root, git, clean, path, run } = createFixture(t);
    git('worktree', 'add', '-b', 'topic', path);
    writeFileSync(join(dir, 'state'), '');
    run(process.execPath, CLI, 'init', dir, root);
    expect(clean()).not.toMatch(/checkout\.removed/);
    writeFileSync(
      join(dir, 'gh'),
      readFileSync(join(dir, 'gh'), 'utf8').replace(
        'echo diverged',
        'echo ahead',
      ),
    );
    expect(clean()).toMatch(/in default branch/);
    expect(existsSync(path)).toBe(false);
  });
});

describe('expected command failures', () => {
  const cases = [
    {
      name: 'missing setup',
      args: ['service', 'install', '--dry-run'],
      message: /^auto-sweep isn't set up yet\. Run "auto-sweep init <path>"/,
    },
    {
      name: 'damaged setup',
      args: ['service', 'install', '--dry-run'],
      roots: '{',
      message: /^Cannot use the saved folders in .*roots\.json/,
    },
    {
      name: 'missing service',
      args: ['service', 'start'],
      message: /^No service registration found\./,
    },
    {
      name: 'missing folder',
      args: ['init', '/missing/folder'],
      message: /^Cannot open folder \/missing\/folder/,
    },
  ];
  for (const { name, args, roots, message } of cases) {
    it(`should explain a ${name} on one line without a stack trace`, (t) => {
      const dir = mkdtempSync(join(tmpdir(), 'auto-sweep-'));
      t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
      if (roots) {
        mkdirSync(join(dir, 'auto-sweep'));
        writeFileSync(join(dir, 'auto-sweep', 'roots.json'), roots);
      }

      const { status, stderr } = spawnSync(process.execPath, [CLI, ...args], {
        env: { ...process.env, XDG_CONFIG_HOME: dir },
        encoding: 'utf8',
      });

      expect(status).not.toBe(0);
      expect(stderr).toMatch(message);
      expect(stderr.trim().split('\n').length).toBe(1);
    });
  }
});
