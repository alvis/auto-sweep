import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import type { TestContext } from 'vitest';

import type { run } from '#adapters/host/process';

/** answers each command the checkout adapters read */
export interface Replies {
  worktrees: string;
  gitDir: string;
  head: string;
  status: string;
  index: string;
  hash: string;
  sparse: string;
  staged: string;
  origin: string;
  remotes: string;
  workspaces: string;
  parent: string;
  store: string;
}

/** identity reported for every clean checkout */
export const TIP = 'a'.repeat(40);

const COMMANDS: Array<[keyof Replies, RegExp]> = [
  ['worktrees', /^git worktree list /],
  ['gitDir', /^git rev-parse --absolute-git-dir$/],
  ['head', /^git rev-parse HEAD$/],
  ['status', /^git --no-optional-locks status /],
  ['index', /^git --no-optional-locks ls-files /],
  ['hash', /^git hash-object /],
  // git fails for an absent setting unless the command gives a default
  ['sparse', /^git config --bool --default false --get core\.sparseCheckout$/],
  ['staged', /^git --no-optional-locks diff --cached /],
  ['origin', /^git remote get-url origin$/],
  ['remotes', /^jj --ignore-working-copy git remote list$/],
  ['workspaces', /^jj --ignore-working-copy workspace list /],
  ['parent', /^jj \S+ log /],
  ['store', /^jj --ignore-working-copy git root$/],
];

/**
 * stands in for git and jj over an otherwise clean repository
 * @param replies outputs or failures that differ from a clean repository
 * @returns command runner that rejects anything unexpected
 */
export function createRun(
  replies: Partial<Record<keyof Replies, string | Error>> = {},
): typeof run {
  return async (cwd, command, ...args) => {
    const line = [command, ...args].join(' ');
    const key = COMMANDS.find(([, pattern]) => pattern.test(line))?.[0];
    if (!key) {
      throw new Error('unexpected command: ' + line);
    }
    const defaults: Replies = {
      worktrees: '',
      // an absent directory holds no operation markers
      gitDir: join(cwd, 'no-git-dir'),
      head: TIP,
      status: '',
      index: '',
      hash: '',
      sparse: 'false',
      staged: '',
      origin: 'git@github.com:demo/repo.git',
      remotes: 'origin git@github.com:demo/repo.git',
      workspaces: '',
      parent: TIP,
      store: join(cwd, '.git'),
    };
    const reply = replies[key] ?? defaults[key];
    if (reply instanceof Error) {
      throw reply;
    }

    return reply;
  };
}

/**
 * creates a temporary directory removed with the active test
 * @param context active test
 * @returns canonical directory path
 */
export function createSandbox(context: TestContext): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'auto-sweep-unit-')));
  context.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));

  return dir;
}

/**
 * lays out the directory of a linked Git worktree
 * @param path worktree directory
 * @returns the same directory
 */
export function addWorktree(path: string): string {
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, '.git'), 'gitdir: elsewhere\n');

  return path;
}

/**
 * lays out a secondary jj workspace that points back to its owner
 * @param root owning repository
 * @param path workspace directory
 * @returns the same directory
 */
export function addWorkspace(root: string, path: string): string {
  mkdirSync(join(root, '.jj', 'repo'), { recursive: true });
  mkdirSync(join(path, '.jj'), { recursive: true });
  writeFileSync(
    join(path, '.jj', 'repo'),
    relative(join(path, '.jj'), join(root, '.jj', 'repo')) + '\n',
  );

  return path;
}

/**
 * renders the porcelain worktree list, primary checkout first
 * @param root primary checkout
 * @param records fields of each linked worktree
 * @returns null-separated output
 */
export function listPorcelain(root: string, ...records: string[][]): string {
  return [['worktree ' + root, 'HEAD ' + TIP], ...records]
    .map((fields) => fields.join('\0') + '\0\0')
    .join('');
}

/**
 * renders the templated jj workspace list
 * @param entries workspace names and directories
 * @returns null-separated output
 */
export function listRecords(...entries: Array<[string, string]>): string {
  return entries.map(([name, path]) => `${name}\0${path}\0`).join('');
}
