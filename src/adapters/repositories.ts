import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';

import { run } from './host/process';

import type { Dirent } from 'node:fs';

const DISCOVERY_BATCH = 64;

/**
 * stops traversal at each repository boundary
 * @param root configured directory
 * @param stopped checks for shutdown during deep folder discovery
 * @yields {string} repository paths
 */
export async function* findRepositories(
  root: string,
  stopped?: () => boolean,
): AsyncGenerator<string> {
  const folders = [root];
  // Breadth first so a deep subtree cannot block discovery of sibling repositories.
  for (let index = 0; index < folders.length && !stopped?.(); index++) {
    const directory = folders[index]!;
    if (index % DISCOVERY_BATCH === 0) {
      await setImmediate();
    }
    const entries = readFolder(directory, directory === root);
    const marker = findMarker(directory, entries);
    if (marker) {
      if (lstatSync(marker, { throwIfNoEntry: false })?.isDirectory()) {
        yield directory;
      }
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name !== 'node_modules') {
        folders.push(join(directory, entry.name));
      }
    }
  }
}

/**
 * lists a folder that may disappear while its siblings are searched
 * @param directory folder to list
 * @param required whether its absence is a failure
 * @returns folder entries
 */
function readFolder(directory: string, required: boolean): Dirent[] {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (
      !required &&
      error instanceof Error &&
      'code' in error &&
      error.code === 'ENOENT'
    ) {
      return [];
    }
    throw error;
  }
}

/**
 * locates the metadata that is a directory only in the owning repository
 * @param directory folder being searched
 * @param entries contents of the folder
 * @returns metadata path, or undefined outside a checkout
 */
function findMarker(directory: string, entries: Dirent[]): string | undefined {
  const names = new Set(entries.map((entry) => entry.name));
  if (names.has('.jj')) {
    return join(directory, '.jj', 'repo');
  }

  return names.has('.git') ? join(directory, '.git') : undefined;
}

/**
 * extracts the GitHub owner and repository from origin
 * @param root local repository
 * @returns repository slug for supported URLs
 */
export async function readOrigin(root: string): Promise<string | undefined> {
  const url = existsSync(join(root, '.git'))
    ? await run(root, 'git', 'remote', 'get-url', 'origin').catch(
        (error: unknown) => {
          // Git reserves exit code 2 for a missing remote.
          if (error instanceof Error && 'code' in error && error.code === 2) {
            return undefined;
          }
          throw error;
        },
      )
    : /^origin\s+(\S+)/m.exec(
        await run(root, 'jj', '--ignore-working-copy', 'git', 'remote', 'list'),
      )?.[1];

  return url?.match(
    /^(?:https:\/\/github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i,
  )?.[1];
}
