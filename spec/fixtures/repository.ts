import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { vi } from 'vitest';

import type { TestContext } from 'vitest';

/** runs a real tool and returns its output without the final line ending */
type Tool = (...args: string[]) => string;

/** locates a real repository and the tools that act on it */
export interface Repository {
  /** disposable folder that holds the repository */
  dir: string;
  root: string;
  git: Tool;
  jj: Tool;
}

/**
 * creates a folder removed with the active test, and keeps personal Git and jj settings out of it
 * @param context active test
 * @returns canonical directory path
 */
export function createFolder(context: TestContext): string {
  // the native call also expands the short names that Windows gives temporary folders
  const dir = realpathSync.native(
    mkdtempSync(join(tmpdir(), 'auto-sweep-int-')),
  );
  context.onTestFinished(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  const settings = join(dir, 'settings');
  mkdirSync(settings);
  const gitConfig = join(settings, 'gitconfig');
  const jjConfig = join(settings, 'jj.toml');
  writeFileSync(
    gitConfig,
    '[user]\nname = Tester\nemail = test@example.org\n[core]\nautocrlf = false\n',
  );
  writeFileSync(
    jjConfig,
    '[user]\nname = "Tester"\nemail = "test@example.org"\n',
  );
  vi.stubEnv('GIT_CONFIG_GLOBAL', gitConfig);
  vi.stubEnv('JJ_CONFIG', jjConfig);

  return dir;
}

/**
 * creates a repository with one commit on main and a GitHub origin
 * @param context active test
 * @returns repository and its tools
 */
export function createRepository(context: TestContext): Repository {
  const dir = createFolder(context);
  const root = join(dir, 'repo');
  const git = bindTool('git', root);
  const jj = bindTool('jj', root);
  mkdirSync(root);
  git('init', '--initial-branch', 'main');
  git('remote', 'add', 'origin', 'git@github.com:demo/repo.git');
  writeFileSync(join(root, '.gitignore'), 'cache\n');
  git('add', '.gitignore');
  git('commit', '--message', 'base');

  return { dir, root, git, jj };
}

/**
 * runs a tool inside one folder
 * @param command executable name
 * @param cwd working directory of each call
 * @returns runner that throws when the tool fails
 */
function bindTool(command: string, cwd: string): Tool {
  return (...args) =>
    execFileSync(command, args, {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
    }).trimEnd();
}
