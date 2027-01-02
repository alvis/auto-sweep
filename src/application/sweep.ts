import { listCheckouts } from '#adapters/checkouts';
import { readHints } from '#adapters/github/hints';
import { readSnapshot } from '#adapters/github/requests';
import { readOrigin } from '#adapters/repositories';
import { indexActivity } from '#domain/activity';
import { forEachLimited } from '#kernel/concurrency';

import { discoverRepositories } from './sweep/discovery';
import { createConfirmation } from './sweep/evidence';
import { reportFailure } from './sweep/failure';
import {
  describeProtection,
  identifyCheckout,
  inspectCheckout,
} from './sweep/inspection';
import { createRemovalQueue } from './sweep/removals';

import type { Hint } from '#adapters/github/hints';
import type { History, Snapshot } from '#adapters/github/requests';
import type { Checkout } from '#domain/checkout';
import type { Pull } from '#domain/pull-requests';

import type { Journal } from './journal';
import type { Enqueue } from './sweep/removals';

/** binds a scan to one generation of the foreground pause state */
export interface SweepParams {
  roots: readonly string[];
  journal: Journal;
  allowed: () => boolean;
  trackActivity?: boolean;
  progress?: (root: string) => void;
  stopped?: () => boolean;
  subscribe?: (root: string, repo: string, pull: Pull) => void;
  history?: Map<string, History>;
  reuse?: boolean;
  scope?: Map<string, string>;
  register?: (root: string, repo: string) => void;
}

/** shares one removal queue and one set of hints across repositories */
interface Scan extends SweepParams {
  hints?: Map<string, Hint>;
  enqueue: Enqueue;
}

/** carries the evidence for one repository to its candidates */
interface Evidence {
  root: string;
  candidates: Checkout[];
  snapshot: Snapshot;
  /** when the snapshot was requested, or zero when it predates this scan */
  readAt: number;
}

const REPOSITORY_LIMIT = 6;
const CHECKOUT_LIMIT = 3;

/**
 * isolates failures to the affected checkout or repository
 * @param params current scan
 */
export async function sweep(params: SweepParams): Promise<void> {
  const { journal, scope, stopped, progress } = params;
  journal.begin(scope ? new Set(scope.values()) : undefined, scope?.keys());
  const scan: Scan = {
    ...params,
    hints: await probeHistory(params),
    enqueue: createRemovalQueue(),
  };
  const active = new Set<string>();
  const repositories = scope ? scope.keys() : discoverRepositories(params);
  await forEachLimited(repositories, REPOSITORY_LIMIT, async (root) => {
    if (stopped?.()) {
      return;
    }
    active.add(root);
    progress?.(root);
    await sweepRepository(root, scan);
    active.delete(root);
    if (!stopped?.()) {
      progress?.([...active][0] ?? 'folders');
    }
  });
}

/**
 * asks GitHub once which known repositories changed before a periodic scan
 * @param params current scan
 * @returns hints by repository, or undefined when nothing may be reused
 */
async function probeHistory(
  params: SweepParams,
): Promise<Map<string, Hint> | undefined> {
  const { reuse, history } = params;

  return !reuse || !history
    ? undefined
    : readHints(
        process.cwd(),
        Array.from(history.values(), (entry) => entry.snapshot.repo),
      );
}

/**
 * checks local state first so that protected checkouts cost no GitHub request
 * @param root repository directory
 * @param scan current scan
 */
async function sweepRepository(root: string, scan: Scan): Promise<void> {
  const { journal, scope, history, reuse, hints, trackActivity } = scan;
  let stage = 'List local checkouts';
  try {
    const checkouts = await listCheckouts(root);
    if (scan.stopped?.() || checkouts.length === 0) {
      return;
    }
    stage = 'Read origin';
    const repo = await readOrigin(root);
    if (!repo || (scope && scope.get(root) !== repo)) {
      return;
    }
    scan.register?.(root, repo);
    if (!scope) {
      journal.view.repos++;
    }
    const candidates = selectCandidates(checkouts, repo, journal);
    if (candidates.length === 0 && !trackActivity) {
      return;
    }
    stage = 'Read GitHub PRs for ' + repo;
    const previous = history?.get(root)?.snapshot;
    const requested = Date.now();
    const snapshot = await readSnapshot({ root, repo, history, reuse, hints });
    if (trackActivity) {
      recordActivity(checkouts, snapshot, journal);
    }
    await inspectCandidates(
      {
        root,
        candidates,
        snapshot,
        readAt: snapshot === previous ? 0 : requested,
      },
      scan,
    );
  } catch (error) {
    reportFailure(journal, { path: root, stage, error });
  }
}

/**
 * reports checkouts with local work and keeps them out of cleanup
 * @param checkouts registered checkouts
 * @param repo GitHub slug
 * @param journal running session
 * @returns checkouts without local protection
 */
function selectCandidates(
  checkouts: Checkout[],
  repo: string,
  journal: Journal,
): Checkout[] {
  return checkouts.filter((checkout) => {
    const row = describeProtection(checkout, repo);
    if (row) {
      journal.observe(row);
    }

    return !row;
  });
}

/**
 * dates each checkout by the latest update in its pull request stack
 * @param checkouts registered checkouts
 * @param snapshot repository evidence
 * @param journal running session
 */
function recordActivity(
  checkouts: Checkout[],
  snapshot: Snapshot,
  journal: Journal,
): void {
  const findLatest = indexActivity(snapshot);
  for (const checkout of checkouts) {
    const date = findLatest(checkout);
    if (date) {
      journal.activityByPath.set(checkout.path, date);
    } else {
      journal.activityByPath.delete(checkout.path);
    }
  }
}

/**
 * settles each candidate, confirming aged or reused evidence before any removal
 * @param evidence repository state
 * @param scan current scan
 */
async function inspectCandidates(
  evidence: Evidence,
  scan: Scan,
): Promise<void> {
  const { root, candidates, snapshot, readAt } = evidence;
  const { journal, history, allowed, subscribe, enqueue } = scan;
  const { repo } = snapshot;
  const confirm = createConfirmation({ root, repo, history }, snapshot, readAt);
  await forEachLimited(candidates, CHECKOUT_LIMIT, async (checkout) => {
    if (scan.stopped?.()) {
      return;
    }
    try {
      const row = await inspectCheckout({
        checkout,
        snapshot,
        dryRun: journal.view.dryRun,
        allowed,
        subscribe,
        enqueue,
        confirm,
      });
      journal.observe(row);
    } catch (error) {
      reportFailure(journal, {
        path: checkout.path,
        stage: 'Verify checkout or remove',
        error,
        owner: root,
      });
      journal.observe({
        ...identifyCheckout(checkout, repo),
        status: 'ERROR',
        reason: 'Verification or removal failed',
      });
    }
  });
}
