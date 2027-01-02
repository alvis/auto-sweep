import type { Checkout } from './checkout';

import type { Pull, Repository } from './pull-requests';

interface Stack {
  branches: Set<string>;
  commits: Set<string>;
  /** latest update of any request in the stack, or zero when unknown */
  latest: number;
}

/**
 * indexes each local stack once without connecting unrelated PRs through the default branch
 * @param repository remote pull request history
 * @returns latest related update for a local branch or detached commit
 */
export function indexActivity(
  repository: Repository,
): (checkout: Pick<Checkout, 'branch' | 'tip'>) => number | undefined {
  const branches = new Map<string, number>();
  const commits = new Map<string, number>();
  for (const stack of listStacks(repository)) {
    if (!stack.latest) {
      continue;
    }
    for (const name of stack.branches) {
      branches.set(name, stack.latest);
    }
    for (const tip of stack.commits) {
      commits.set(tip, Math.max(stack.latest, commits.get(tip) ?? 0));
    }
  }

  return ({ branch, tip }) => {
    if (branch === repository.base) {
      return undefined;
    }

    return branch ? branches.get(branch) : commits.get(tip);
  };
}

/**
 * walks every group of requests connected through a branch
 * @param repository remote pull request history
 * @yields {Stack} each connected group once
 */
function* listStacks(repository: Repository): Generator<Stack> {
  const related = new Map<string, Pull[]>();
  for (const pull of repository.pulls) {
    for (const name of listBranches(pull, repository)) {
      const pulls = related.get(name) ?? [];
      pulls.push(pull);
      related.set(name, pulls);
    }
  }
  const visited = new Set<string>();
  for (const start of related.keys()) {
    if (visited.has(start)) {
      continue;
    }
    const stack = collectStack(start, related, repository);
    for (const name of stack.branches) {
      visited.add(name);
    }
    yield stack;
  }
}

/**
 * gathers the requests reachable from one branch
 * @param start branch in the stack
 * @param related requests by branch
 * @param repository remote pull request history
 * @returns connected branches, local commits and the latest update
 */
function collectStack(
  start: string,
  related: ReadonlyMap<string, Pull[]>,
  repository: Repository,
): Stack {
  const branches = new Set([start]);
  const commits = new Set<string>();
  const queue = [start];
  let latest = 0;
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    for (const pull of related.get(name)!) {
      const added = listBranches(pull, repository).filter(
        (next) => !branches.has(next),
      );
      for (const next of added) {
        branches.add(next);
      }
      queue.push(...added);
      if (isLocal(pull, repository) && pull.head !== repository.base) {
        commits.add(pull.sha);
      }
      latest = Math.max(latest, Date.parse(pull.updatedAt ?? '') || 0);
    }
  }

  return { branches, commits, latest };
}

/**
 * lists the branches through which a request joins a stack
 * @param pull pull request
 * @param repository remote pull request history
 * @returns branch names in this repository, without the default branch
 */
function listBranches(pull: Pull, repository: Repository): string[] {
  const names = isLocal(pull, repository)
    ? [pull.head, pull.base]
    : [pull.base];

  return names.filter((name) => name !== repository.base);
}

/**
 * separates fork heads, which can update a target stack but belong to another namespace
 * @param pull pull request
 * @param repository remote pull request history
 * @returns whether the head branch is in this repository
 */
function isLocal(pull: Pull, repository: Repository): boolean {
  return pull.source?.toLowerCase() === repository.repo.toLowerCase();
}
