import { findRepositories } from '#adapters/repositories';

import { reportFailure } from './failure';

import type { Journal } from '../journal';

/** limits discovery to trusted folders and a running session */
export interface DiscoveryParams {
  roots: readonly string[];
  journal: Journal;
  stopped?: () => boolean;
}

/**
 * finds each repository once, even below overlapping roots
 * @param params trusted folders
 * @yields {string} repository directory
 */
export async function* discoverRepositories(
  params: DiscoveryParams,
): AsyncGenerator<string> {
  const { roots, journal, stopped } = params;
  const seen = new Set<string>();
  for (const folder of roots) {
    try {
      for await (const root of findRepositories(folder, stopped)) {
        if (stopped?.()) {
          return;
        }
        if (seen.has(root)) {
          continue;
        }

        seen.add(root);
        yield root;
      }
    } catch (error) {
      reportFailure(journal, { path: folder, stage: 'Read directory', error });
    }
  }
}
