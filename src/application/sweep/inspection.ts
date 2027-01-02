import { basename } from 'node:path';

import { removeCheckout } from '#adapters/checkouts';
import { assessCheckout, findStack } from '#domain/eligibility';

import type { Snapshot } from '#adapters/github/requests';
import type { Checkout } from '#domain/checkout';
import type { Row } from '#domain/events';
import type { Pull } from '#domain/pull-requests';

import type { Confirm } from './evidence';
import type { Enqueue } from './removals';

/** combines the evidence for one candidate with the guarded removal step */
interface Inspection {
  checkout: Checkout;
  snapshot: Snapshot;
  dryRun: boolean;
  allowed: () => boolean;
  enqueue: Enqueue;
  confirm: Confirm;
  subscribe?: (root: string, repo: string, pull: Pull) => void;
}

const PROTECTION_REASONS = {
  staged: 'Staged Git changes',
  hidden: 'Hidden Git changes',
  untracked: 'Untracked files',
  dirty: 'Local changes or nonempty working copy',
  locked: 'Worktree locked',
  busy: 'Lock or operation in progress',
  changed: 'Local tip changed',
  stale:
    'jj working copy is stale. Review it before running jj workspace update-stale.',
  broken: 'Cannot verify checkout. Check local Git or jj metadata.',
};

/**
 * explains why local state rules out cleanup before any remote check
 * @param checkout registered checkout
 * @param repo GitHub slug
 * @returns protected row, or undefined for a cleanup candidate
 */
export function describeProtection(
  checkout: Checkout,
  repo: string,
): Row | undefined {
  if (!checkout.protection) {
    return;
  }

  return {
    ...identifyCheckout(checkout, repo),
    status: checkout.protection === 'locked' ? 'LOCKED' : 'PROTECTED',
    reason: PROTECTION_REASONS[checkout.protection],
  };
}

/**
 * preserves path identity across branch and status transitions
 * @param checkout registered checkout
 * @param repo GitHub slug
 * @returns common event fields
 */
export function identifyCheckout(
  checkout: Checkout,
  repo: string,
): Omit<Row, 'status' | 'reason'> {
  return {
    path: checkout.path,
    repo,
    name: checkout.workspace ?? checkout.branch ?? basename(checkout.path),
    kind: checkout.workspace ? 'jj' : 'Git',
    tip: checkout.tip || undefined,
  };
}

/**
 * settles one candidate, removing it only with permission and recent evidence
 * @param context local and remote evidence
 * @returns latest disposition
 */
export async function inspectCheckout(context: Inspection): Promise<Row> {
  const { snapshot, dryRun, allowed, enqueue } = context;
  const row = await assess(context, snapshot);
  if (row.status !== 'PREVIEW' || dryRun) {
    return row;
  }
  if (!allowed()) {
    return { ...row, status: 'PROTECTED', reason: 'Cleanup suspended' };
  }

  return enqueue(async () => removeFinished(context, row));
}

/**
 * decides again at the front of the queue, since a request can reopen during the wait
 * @param context local and remote evidence
 * @param finished checkout that was eligible when it was queued
 * @returns latest disposition
 */
async function removeFinished(
  context: Inspection,
  finished: Row,
): Promise<Row> {
  const { checkout, snapshot, allowed, confirm } = context;
  const refusal: Row = {
    ...finished,
    status: 'PROTECTED',
    reason: 'Local state changed or cleanup paused',
  };
  if (!allowed()) {
    return refusal;
  }
  const row = await assess(context, await confirm());
  if (row.status !== 'PREVIEW') {
    return row;
  }
  const removed = await removeCheckout({
    checkout,
    repository: snapshot.repo,
    allowed,
  });

  return removed ? { ...row, status: 'REMOVED' } : refusal;
}

/**
 * subscribes to the connected stack and checks eligibility without removing anything
 * @param context candidate and its listeners
 * @param snapshot remote evidence to judge by
 * @returns disposition, which is a preview for a finished checkout
 */
async function assess(context: Inspection, snapshot: Snapshot): Promise<Row> {
  const { checkout } = context;
  const identity = identifyCheckout(checkout, snapshot.repo);
  if (checkout.branch === snapshot.base) {
    return { ...identity, status: 'PROTECTED', reason: 'Default branch' };
  }
  const heads = findHeads(checkout, snapshot);
  const head = heads.find((pull) => pull.sha === checkout.tip) ?? heads[0];
  const row = head ? { ...identity, pr: head.number } : identity;
  const related = followStacks(heads, context, snapshot);
  let reason: string | undefined = assessCheckout(checkout, snapshot);
  if (reason === 'compare') {
    const contained = await snapshot.isAncestor(checkout);
    if (contained === undefined) {
      return {
        ...row,
        status: 'PROTECTED',
        reason:
          'GitHub comparison unavailable (404). The tip may be local only.',
      };
    }
    reason = contained ? 'in default branch' : undefined;
  }

  return reason
    ? { ...row, status: 'PREVIEW', reason }
    : { ...row, ...explainWait(head, related) };
}

/**
 * finds the requests opened from a checkout
 * @param checkout local candidate
 * @param snapshot repository evidence
 * @returns requests whose head is this branch or detached commit
 */
function findHeads(checkout: Checkout, snapshot: Snapshot): Pull[] {
  const { pulls, repo } = snapshot;

  return pulls.filter(
    (pull) =>
      pull.source?.toLowerCase() === repo.toLowerCase() &&
      (checkout.branch
        ? pull.head === checkout.branch
        : pull.sha === checkout.tip),
  );
}

/**
 * listens to every open request that can change the outcome for a checkout
 * @param heads requests opened from the checkout
 * @param context candidate and its listeners
 * @param snapshot remote evidence to judge by
 * @returns number of the first open request in the connected stacks
 */
function followStacks(
  heads: Pull[],
  context: Inspection,
  snapshot: Snapshot,
): number | undefined {
  const { checkout, subscribe } = context;
  const open = heads
    .flatMap((head) => [...findStack(head.head, snapshot)])
    .filter((pull) => pull.open);
  for (const pull of open) {
    subscribe?.(checkout.root, snapshot.repo, pull);
  }

  return open[0]?.number;
}

/**
 * explains what a checkout without a finished request is waiting for
 * @param head request opened from the checkout
 * @param related first open request in its stack
 * @returns status and reason
 */
function explainWait(
  head?: Pull,
  related?: number,
): Pick<Row, 'status' | 'reason'> {
  if (head?.open) {
    return { status: 'OPEN', reason: 'Pull request open' };
  }

  return related === undefined
    ? { status: 'WATCHING', reason: 'No verified merge or closed stack' }
    : { status: 'WAITING', reason: `Related request #${related} is open` };
}
