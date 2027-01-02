import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { describe, expect, it } from 'vitest';

import { CLI, createFixture } from './fixtures/repository';

describe('checkout removal', () => {
  it(
    'should finish a Git removal that outlasts the command time limit',
    { timeout: 120_000 },
    (t) => {
      const { dir, git, path, run, clean } = createFixture(t);
      git('worktree', 'add', '-b', 'topic', path);
      const executable = run('which', 'git');
      writeFileSync(
        join(dir, 'git'),
        `#!/bin/sh
case "$*" in "worktree remove "*) sleep 61;; esac
exec "${executable}" "$@"
`,
        { mode: 0o755 },
      );

      expect(clean()).toMatch(/checkout\.removed/);
      expect(existsSync(path)).toBe(false);
    },
  );

  it('should keep untracked files that the Git configuration hides', (t) => {
    const { git, path, clean } = createFixture(t);
    git('worktree', 'add', '-b', 'topic', path);
    git('config', 'status.showUntrackedFiles', 'no');
    writeFileSync(join(path, 'notes'), 'unsaved');

    expect(clean()).toMatch(/Local changes/);
    expect(readFileSync(join(path, 'notes'), 'utf8')).toBe('unsaved');
  });

  it('should keep a jj workspace whose empty change has a description', (t) => {
    const { path, root, run, clean } = createFixture(t);
    run('jj', 'git', 'init', '--colocate', root);
    run('jj', '-R', root, 'workspace', 'add', path, '-r', '@-');
    run('jj', '-R', path, 'describe', '-m', 'planned work');

    expect(clean()).toMatch(/Local changes/);
    expect(existsSync(path)).toBe(true);
  });

  it('should finish a removal in progress when the terminal interrupts cleanup', async (t) => {
    const { dir, env, git, path, run } = createFixture(t);
    git('worktree', 'add', '-b', 'topic', path);
    const executable = run('which', 'git');
    writeFileSync(
      join(dir, 'git'),
      `#!/bin/sh
case "$*" in "worktree remove "*) touch "${dir}/removing"; sleep 2;; esac
exec "${executable}" "$@"
`,
      { mode: 0o755 },
    );
    const child = spawn(process.execPath, [CLI, 'clean'], {
      cwd: dir,
      env,
      detached: true,
    });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString();
    });
    const closed = once(child, 'close');
    for (let i = 0; i < 100 && !existsSync(join(dir, 'removing')); i++) {
      await delay(100);
    }
    // a terminal signals the whole foreground process group
    process.kill(-child.pid!, 'SIGINT');
    await closed;

    expect(output).toMatch(/checkout\.removed/);
    expect(existsSync(path)).toBe(false);
  });

  it('should remove a finished jj workspace without updating its stale primary', (t) => {
    const { git, path, root, run, clean } = createFixture(t);
    run('jj', 'git', 'init', '--colocate', root);
    run('jj', '-R', root, 'workspace', 'add', path, '-r', '@-');
    run('jj', '-R', path, 'rebase', '-r', 'default@', '-d', 'root()');
    writeFileSync(join(root, 'draft'), 'unsaved');
    const head = git('rev-parse', 'HEAD');
    const assertStale = (): void =>
      expect(() => run('jj', '-R', root, 'status')).toThrow(/stale/);
    assertStale();

    expect(clean()).toMatch(/checkout\.removed/);
    expect(existsSync(path)).toBe(false);
    expect(
      run('jj', '-R', root, '--ignore-working-copy', 'workspace', 'list'),
    ).not.toMatch(/topic/);
    assertStale();
    expect(git('rev-parse', 'HEAD')).toBe(head);
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toBe('cache\n');
    expect(readFileSync(join(root, 'draft'), 'utf8')).toBe('unsaved');
  });

  it('should keep a finished jj workspace that is itself stale', (t) => {
    const { path, root, run, clean } = createFixture(t);
    run('jj', 'git', 'init', '--colocate', root);
    run('jj', '-R', root, 'workspace', 'add', path, '-r', '@-');
    run('jj', '-R', root, 'rebase', '-r', 'topic@', '-d', 'root()');

    expect(clean()).toMatch(/working copy is stale/i);
    expect(existsSync(path)).toBe(true);
  });

  it('should remove a finished workspace whose stale primary has no Git directory', (t) => {
    const { dir, path, root, run, clean } = createFixture(t);
    const primary = join(dir, 'primary');
    run('jj', 'git', 'clone', '--no-colocate', root, primary);
    run(
      'jj',
      '-R',
      primary,
      'git',
      'remote',
      'set-url',
      'origin',
      'git@github.com:demo/repo.git',
    );
    run('jj', '-R', primary, 'workspace', 'add', path, '-r', '@-');
    run('jj', '-R', path, 'rebase', '-r', 'default@', '-d', 'root()');
    run(process.execPath, CLI, 'init', primary);
    autoUpdateStale(run, primary);

    expect(clean()).toMatch(/checkout\.removed/);
    expect(existsSync(path)).toBe(false);
    expect(readFileSync(join(primary, '.gitignore'), 'utf8')).toBe('cache\n');
  });

  it('should keep unsaved work in a stale workspace when jj updates stale copies automatically', (t) => {
    const { path, root, run, clean } = createFixture(t);
    run('jj', 'git', 'init', '--colocate', root);
    run(
      'jj',
      '-R',
      root,
      'workspace',
      'add',
      '--no-colocate',
      path,
      '-r',
      'root()',
    );
    writeFileSync(join(path, 'new'), 'unsaved');
    run('jj', '-R', root, 'rebase', '-r', 'topic@', '-d', 'main');
    autoUpdateStale(run, root);

    const output = clean();
    expect(readFileSync(join(path, 'new'), 'utf8')).toBe('unsaved');
    expect(output).toMatch(/working copy is stale/i);
  });
});

/**
 * enables the jj setting that rewrites stale files as a side effect of reading
 * @param run fixture command runner
 * @param root repository to configure
 */
function autoUpdateStale(
  run: (command: string, ...args: string[]) => string,
  root: string,
): void {
  run(
    'jj',
    '-R',
    root,
    '--ignore-working-copy',
    'config',
    'set',
    '--repo',
    'snapshot.auto-update-stale',
    'true',
  );
}
