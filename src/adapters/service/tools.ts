import { execFileSync } from 'node:child_process';
import { accessSync, constants, existsSync } from 'node:fs';
import { delimiter, resolve } from 'node:path';

import { UserError } from '#kernel/errors';

const TOKEN_VARIABLES = [
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GH_ENTERPRISE_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN',
];

/**
 * pins the absolute path of each tool because a login job has a minimal PATH
 * @returns executable paths, without jj when it is not installed
 * @throws {UserError} when git or gh is missing
 */
export function findTools(): string[] {
  return ['git', 'gh', 'jj']
    .map((name) => {
      const path = findExecutable(name);
      if (!path && name !== 'jj') {
        throw new UserError('Missing executable: ' + name);
      }

      return path;
    })
    .filter((path) => path !== undefined);
}

/**
 * searches PATH for a tool and checks that it can run
 * @param name short tool name
 * @returns absolute path, or undefined when it is not installed
 */
function findExecutable(name: string): string | undefined {
  const file = process.platform === 'win32' ? name + '.exe' : name;
  const found = process.env.PATH?.split(delimiter)
    .filter(Boolean)
    .map((directory) => resolve(directory, file))
    .find((path) => existsSync(path));
  if (found) {
    accessSync(found, constants.X_OK);
  }

  return found;
}

/**
 * requires a stored GitHub login because shell tokens do not reach a login job
 * @param gh absolute path of the GitHub CLI
 * @throws {UserError} when no stored account is active
 */
export function requireLogin(gh: string): void {
  const env = { ...process.env };
  for (const name of TOKEN_VARIABLES) {
    delete env[name];
  }
  try {
    execFileSync(
      gh,
      ['auth', 'status', '--active', '--hostname', 'github.com'],
      { env, stdio: 'ignore' },
    );
  } catch {
    throw new UserError(
      'Sign in with gh auth login --hostname github.com before registering.',
    );
  }
}
