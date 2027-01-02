import {
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

import { UserError } from '#kernel/errors';

export const CONFIG_DIRECTORY = resolve(
  process.env.XDG_CONFIG_HOME?.length
    ? process.env.XDG_CONFIG_HOME
    : join(homedir(), '.config'),
  'auto-sweep',
);
const config = join(CONFIG_DIRECTORY, 'roots.json');
const UNUSABLE = `Cannot use the saved folders in ${config}. Run "auto-sweep init <path>" to replace them.`;

/**
 * replaces the trusted root list only after validating every path
 * @param paths explicit directories from the command line
 * @returns canonical roots that were saved
 */
export function saveRoots(paths: string[]): string[] {
  const roots = [...new Set(paths.map(resolveFolder))];
  mkdirSync(CONFIG_DIRECTORY, { recursive: true, mode: 0o700 });
  writeFileSync(config, JSON.stringify(roots, null, 2) + '\n', {
    mode: 0o600,
  });

  return roots;
}

/**
 * follows links to an existing directory
 * @param path directory from the command line
 * @returns canonical absolute path
 */
function resolveFolder(path: string): string {
  let folder: string;
  try {
    folder = realpathSync(path);
  } catch (cause) {
    throw new UserError(
      `Cannot open folder ${path}. Check that it exists and that you can read it.`,
      { cause },
    );
  }
  if (!statSync(folder).isDirectory()) {
    throw new UserError(`${path} is not a folder.`);
  }

  return folder;
}

/**
 * requires a valid saved configuration before any scan
 * @returns absolute repository roots
 */
export function readRoots(): string[] {
  let roots: unknown;
  try {
    roots = JSON.parse(readFileSync(config, 'utf8'));
  } catch (cause) {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') {
      throw new UserError(
        'auto-sweep isn\'t set up yet. Run "auto-sweep init <path>" with the folder that holds your repositories, such as "auto-sweep init ~/code", then try again.',
        { cause },
      );
    }
    throw new UserError(UNUSABLE, { cause });
  }
  if (
    !Array.isArray(roots) ||
    roots.length === 0 ||
    roots.some((root) => typeof root !== 'string' || !isAbsolute(root))
  ) {
    throw new UserError(UNUSABLE);
  }

  return roots;
}
