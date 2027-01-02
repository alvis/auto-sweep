import { run } from '../host/process';

import { readHints } from './hints';

import type { Checkout } from '#domain/checkout';

import type { Pull, Repository } from '#domain/pull-requests';

import type { Hint } from './hints';

/** pairs request history with checks for direct merges */
export interface Snapshot extends Repository {
  isAncestor: (checkout: Checkout) => Promise<boolean | undefined>;
}

/** session-only hints for skipping unchanged, non-destructive checks */
export interface History {
  fingerprint: string;
  snapshot: Snapshot;
  fetched: number;
}

/** names one repository and the session state its evidence may come from */
export interface SnapshotParams {
  root: string;
  repo: string;
  /** optional session storage */
  history?: Map<string, History>;
  /** allow an unchanged periodic read to use previously observed state */
  reuse?: boolean;
  /** changes probed for known repositories before periodic discovery */
  hints?: Map<string, Hint>;
}

type RepositoryApi = (endpoint: string, ...args: string[]) => Promise<string>;

const MAX_AGE = 1_800_000;
/**
 * preserves the configured name across GitHub redirects only for same-repository heads
 * @param repo configured origin slug
 * @returns GitHub CLI projection shared by listing and listener verification
 */
function pullFields(repo: string): string {
  return `{number, updatedAt:.updated_at, head:.head.ref, base:.base.ref, sha:.head.sha,
    source:(if .head.repo.id != null and .head.repo.id == .base.repo.id then ${JSON.stringify(repo)} else .head.repo.full_name end),
    open:(.state=="open"), merged:(.merged_at!=null)}`;
}

/**
 * reads a single PR on attachment to close the interval before notifications started
 * @param root local repository
 * @param repo GitHub slug
 * @param pull expected state from the inventory
 * @returns whether the current state still matches
 */
export async function unchanged(
  root: string,
  repo: string,
  pull: Pull,
): Promise<boolean> {
  const raw = await run(
    root,
    'gh',
    'api',
    '--hostname',
    'github.com',
    `repos/${repo}/pulls/${pull.number}`,
    '--jq',
    pullFields(repo),
  );
  const current: Pull = JSON.parse(raw);

  return (
    current.number === pull.number &&
    current.open === pull.open &&
    current.merged === pull.merged &&
    current.head === pull.head &&
    current.base === pull.base &&
    current.sha === pull.sha &&
    current.source === pull.source &&
    current.updatedAt === pull.updatedAt
  );
}

/**
 * loads all pages when remote changes, events or explicit refreshes require fresh evidence
 * @param params repository and the session state it may reuse
 * @returns repository evidence, scoped to this repository
 */
export async function readSnapshot(params: SnapshotParams): Promise<Snapshot> {
  const { root, repo, history, reuse = false, hints } = params;
  const prior = history?.get(root);
  const hint = history
    ? (hints?.get(repo) ?? (await readHints(root, [repo])).get(repo))
    : undefined;
  if (
    reuse &&
    prior?.snapshot.repo === repo &&
    hint?.fingerprint === prior.fingerprint &&
    Date.now() - prior.fetched < MAX_AGE
  ) {
    return prior.snapshot;
  }
  history?.delete(root);
  const api = bindApi(root, repo);
  const base = hint?.base ?? (await api('', '--jq', '.default_branch'));
  if (!base || base === 'null') {
    throw Error('Missing default branch');
  }
  const rows = await api(
    '/pulls?state=all&per_page=100',
    '--paginate',
    '--jq',
    '.[] | ' + pullFields(repo),
  );
  const pulls: Pull[] = rows
    ? rows.split('\n').map((line) => JSON.parse(line))
    : [];
  const compare = createComparison(api, base);
  const snapshot: Snapshot = {
    base,
    pulls,
    repo,
    isAncestor: async (checkout) =>
      checkout.branch !== base &&
      pulls.every((pull) => !pull.open || !isRelated(pull, checkout)) &&
      compare(checkout.tip),
  };
  if (hint) {
    history?.set(root, {
      snapshot,
      fingerprint: hint.fingerprint,
      fetched: Date.now(),
    });
  }

  return snapshot;
}

/**
 * limits GitHub reads to one repository
 * @param root working directory for the GitHub CLI
 * @param repo GitHub slug
 * @returns reader for endpoints below the repository
 */
function bindApi(root: string, repo: string): RepositoryApi {
  return async (endpoint, ...args) =>
    run(
      root,
      'gh',
      'api',
      '--hostname',
      'github.com',
      'repos/' + repo + endpoint,
      ...args,
    );
}

/**
 * checks direct ancestry once per distinct tip, and again after a failed request
 * @param api repository reader
 * @param base default branch
 * @returns lookup that is undefined for a tip GitHub does not know
 */
function createComparison(
  api: RepositoryApi,
  base: string,
): (tip: string) => Promise<boolean | undefined> {
  const comparisons = new Map<string, Promise<boolean | undefined>>();
  const compare = async (tip: string): Promise<boolean | undefined> => {
    try {
      const status = await api(
        '/compare/' + tip + '...' + encodeURIComponent(base),
        '--jq',
        '.status',
      );

      return status === 'ahead' || status === 'identical';
    } catch (error) {
      if (
        error instanceof Error &&
        'stderr' in error &&
        /HTTP 404\b/.test(String(error.stderr))
      ) {
        return undefined;
      }
      comparisons.delete(tip);
      throw error;
    }
  };

  return async (tip) => {
    const result = comparisons.get(tip) ?? compare(tip);
    comparisons.set(tip, result);

    return result;
  };
}

/**
 * tells whether a request still uses the branch or commit of a checkout
 * @param pull pull request
 * @param checkout local candidate
 * @returns whether the request refers to the checkout
 */
function isRelated(pull: Pull, checkout: Checkout): boolean {
  return (
    pull.sha === checkout.tip ||
    pull.head === checkout.branch ||
    pull.base === checkout.branch
  );
}
