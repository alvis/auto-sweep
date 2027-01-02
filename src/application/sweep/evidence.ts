import { readSnapshot } from '#adapters/github/requests';

import type { Snapshot, SnapshotParams } from '#adapters/github/requests';

/** returns repository evidence recent enough to authorize a removal */
export type Confirm = () => Promise<Snapshot>;

/** long enough to share one read between quick removals, short enough to notice a reopened request */
const LIFETIME = 10_000;

/**
 * reads GitHub again once the evidence has aged, such as behind a slow removal
 * @param source repository to read
 * @param snapshot evidence that the scan started with
 * @param readAt when that evidence was requested, or zero when it predates the scan
 * @returns confirmation step shared by the candidates of one repository
 */
export function createConfirmation(
  source: Pick<SnapshotParams, 'root' | 'repo' | 'history'>,
  snapshot: Snapshot,
  readAt: number,
): Confirm {
  let latest = Promise.resolve(snapshot);
  let requested = readAt;

  return async () => {
    if (Date.now() - requested > LIFETIME) {
      requested = Date.now();
      latest = readSnapshot(source);
    }

    return latest;
  };
}
