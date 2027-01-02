import type { Checkout } from './checkout';
import type { Pull, Repository } from './pull-requests';

/** distinguishes a proven cleanup reason from a request for additional ancestry evidence */
export type Verdict = 'merged' | 'closed stack' | 'compare' | undefined;

/**
 * evaluates the exact head against the entire connected stack
 * @param checkout local candidate
 * @param repository pull requests and default branch
 * @returns cleanup verdict, leaving ambiguous branches untouched
 */
export function assessCheckout(
  checkout: Pick<Checkout, 'branch' | 'tip'>,
  repository: Repository,
): Verdict {
  const { base, pulls, repo } = repository;
  if (checkout.branch === base) {
    return;
  }
  const heads = pulls.filter(
    (pull) => pull.sha === checkout.tip || pull.head === checkout.branch,
  );
  if (heads.length === 0) {
    return 'compare';
  }
  const isLocal = (pull: Pull): boolean =>
    pull.source?.toLowerCase() === repo.toLowerCase();
  const matches = heads.filter(
    (pull) =>
      isLocal(pull) &&
      pull.sha === checkout.tip &&
      (!checkout.branch || pull.head === checkout.branch),
  );
  const [first] = matches;
  if (first) {
    const group = findStack(first.head, repository);
    if (
      group.every((pull) => !pull.open) &&
      matches.every((pull) => group.includes(pull))
    ) {
      if (matches.some((pull) => pull.merged && pull.base === base)) {
        return 'merged';
      }
      if (
        group.every(isLocal) &&
        group.some((pull) => !pull.merged) &&
        hasUniqueRoot(group, base)
      ) {
        return 'closed stack';
      }
    }
  }
  const merged = heads.some(
    (head) =>
      head.sha === checkout.tip &&
      head.merged &&
      findStack(head.head, repository).every(
        (pull) => pull.merged && !pull.open,
      ),
  );

  return merged ? 'compare' : undefined;
}

/**
 * connects related requests without joining independent stacks through the default branch
 * @param branch head branch
 * @param repository pull requests and default branch
 * @returns transitive set of related requests
 */
export function findStack(branch: string, repository: Repository): Pull[] {
  const names = new Set([branch]);
  const group = new Set<Pull>();
  for (let previous = -1; previous !== group.size;) {
    previous = group.size;
    for (const pull of repository.pulls) {
      if (!names.has(pull.head) && !names.has(pull.base)) {
        continue;
      }
      group.add(pull);
      names.add(pull.head);
      if (pull.base !== repository.base) {
        names.add(pull.base);
      }
    }
  }

  return [...group];
}

/**
 * rejects reused heads, missing ancestors and cycles before treating closure as abandonment
 * @param group connected requests
 * @param base default branch
 * @returns whether every path ends at the default branch
 */
function hasUniqueRoot(group: Pull[], base: string): boolean {
  const parents = new Map<string, string>();
  for (const pull of group) {
    if (parents.has(pull.head) || pull.head === base) {
      return false;
    }
    parents.set(pull.head, pull.base);
  }
  for (const head of parents.keys()) {
    let name = head;
    for (let depth = 0; depth < parents.size && name !== base; depth++) {
      name = parents.get(name) ?? '';
    }
    if (name !== base) {
      return false;
    }
  }

  return true;
}
