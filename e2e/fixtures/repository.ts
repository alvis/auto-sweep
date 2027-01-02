import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, inject } from 'vitest';

import type { TestContext } from 'vitest';

/** provides a temporary checkout and its local command environment */
interface Fixture {
  dir: string;
  path: string;
  root: string;
  env: NodeJS.ProcessEnv;
  run: (command: string, ...args: string[]) => string;
  git: (...args: string[]) => string;
  state: (open: boolean) => void;
  clean: (...args: string[]) => string;
}

const PACKAGE_ROOT = inject('packageRoot');
/** executable of the packed package */
export const CLI = join(PACKAGE_ROOT, 'bin', 'cli.mjs');
/** entry the login service runs */
export const WORKER = join(PACKAGE_ROOT, 'lib', 'worker.js');

const pr = {
  head: 'topic',
  base: 'main',
  source: 'demo/repo',
  sha: 'abc',
  number: 1,
  open: false,
  merged: false,
};

/**
 * creates a disposable repository with a local GitHub CLI stand-in
 * @param context active test owning the temporary directory
 * @returns repository commands and controlled remote state
 */
export function createFixture(context: TestContext): Fixture {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'auto-sweep-')));
  context.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'repo');
  const path = join(dir, 'topic');
  const env = {
    ...process.env,
    PATH: dir + ':' + process.env.PATH,
    XDG_CONFIG_HOME: dir,
    HOME: dir,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Tester',
    GIT_AUTHOR_EMAIL: 'test@example.org',
    GIT_COMMITTER_NAME: 'Tester',
    GIT_COMMITTER_EMAIL: 'test@example.org',
    JJ_USER: 'Tester',
    JJ_EMAIL: 'test@example.org',
  };
  const run = (cmd: string, ...args: string[]): string =>
    execFileSync(cmd, args, {
      cwd: dir,
      env,
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();
  const git = (...args: string[]): string => run('git', '-C', root, ...args);
  run('git', 'init', '-b', 'main', root);
  git('remote', 'add', 'origin', 'git@github.com:demo/repo.git');
  writeFileSync(join(root, '.gitignore'), 'cache\n');
  git('add', '.gitignore');
  git('commit', '-m', 'base');
  const sha = git('rev-parse', 'HEAD');
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/sh
cd "$XDG_CONFIG_HOME" || exit 1
case "$*" in
 *"event listen"*) touch attached; echo '{}'; exec sleep 10;;
 *"/pulls?"*) if [ -f attached ]; then cat closed; else cat state; fi;;
 *"/compare/"*) echo diverged;;
 *) echo main;;
esac
`,
    { mode: 0o755 },
  );
  const state = (open: boolean): void =>
    writeFileSync(join(dir, 'state'), JSON.stringify({ ...pr, sha, open }));
  state(false);
  writeFileSync(
    join(dir, 'closed'),
    JSON.stringify({ ...pr, sha, merged: true }),
  );
  const command = (...args: string[]): string =>
    run(process.execPath, CLI, ...args);
  expect(() => command('clean')).toThrow(
    expect.objectContaining({
      status: 1,
      stdout: expect.stringMatching(/"event":"error".*auto-sweep init/),
    }),
  );
  command('init', root);

  return {
    dir,
    env,
    root,
    path,
    git,
    run,
    state,
    clean: (...args: string[]): string => command('clean', ...args),
  };
}
