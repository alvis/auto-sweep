import { describe, expect, it } from 'vitest';

import { assessCheckout, findStack } from '#domain/eligibility';

import type { Verdict } from '#domain/eligibility';
import type { Pull } from '#domain/pull-requests';

const pr = {
  head: 'topic',
  base: 'main',
  source: 'demo/repo',
  sha: 'abc',
  number: 1,
  open: false,
  merged: false,
};

const child = { ...pr, head: 'child', base: 'topic', sha: 'def', number: 2 };
const repository = { base: 'main', repo: 'demo/repo' };
const decide = (...pulls: Pull[]): Verdict =>
  assessCheckout({ tip: 'abc', branch: 'topic' }, { ...repository, pulls });

describe('fn:assessCheckout', () => {
  it('should accept a closed stack only after every related request finishes', () => {
    expect(decide(pr, child)).toBe('closed stack');
    expect(decide(pr, { ...child, open: true })).toBeUndefined();
    expect(decide({ ...pr, merged: true })).toBe('merged');
  });
  it('should protect stale heads, forks, cycles and reused branches', () => {
    expect(decide({ ...pr, base: 'child' }, child)).toBeUndefined();
    expect(decide({ ...pr, source: 'fork/repo' })).toBeUndefined();
    expect(decide({ ...pr, sha: 'old' })).toBeUndefined();
    expect(decide(pr, { ...pr, number: 3 })).toBeUndefined();
    expect(decide({ ...pr, base: 'missing' })).toBeUndefined();
  });
  it('should require comparison for direct merges and protect the default branch', () => {
    expect(decide()).toBe('compare');
    expect(
      assessCheckout(
        { tip: 'abc', branch: 'main' },
        { ...repository, pulls: [pr] },
      ),
    ).toBeUndefined();
    expect(decide({ ...pr, merged: true, base: 'parent' })).toBe('compare');
  });
});
describe('fn:findStack', () => {
  it('should follow ancestors and siblings without connecting unrelated default branch requests', () => {
    const sibling = { ...child, head: 'sibling' };
    const pulls = [sibling, pr, child, { ...pr, head: 'unrelated' }];
    expect(new Set(findStack('child', { ...repository, pulls }))).toStrictEqual(
      new Set([sibling, child, pr]),
    );
  });
});

describe('fn:assessCheckout for checkouts that must be kept', () => {
  it('should keep a stack holding a fork head', () => {
    expect(decide(pr, { ...child, source: 'fork/repo' })).toBeUndefined();
    expect(decide(pr, { ...child, source: null })).toBeUndefined();
  });

  it('should keep a branch whose matching request is still open', () => {
    expect(decide({ ...pr, open: true })).toBeUndefined();
    expect(
      decide({ ...pr, merged: true }, { ...child, open: true }),
    ).toBeUndefined();
  });

  it('should keep a closed stack whose default branch is also a head', () => {
    expect(
      decide(pr, { ...child, head: 'main', base: 'topic' }),
    ).toBeUndefined();
  });

  it('should keep a stacked branch whose ancestor request is missing', () => {
    expect(decide({ ...pr, base: 'gone' }, child)).toBeUndefined();
  });

  it('should keep a merged branch that gained commits after the merge', () => {
    expect(
      assessCheckout(
        { tip: 'newer', branch: 'topic' },
        { ...repository, pulls: [{ ...pr, merged: true }] },
      ),
    ).toBeUndefined();
  });

  it('should judge a detached commit by the request with the same head commit', () => {
    expect(
      assessCheckout(
        { tip: 'abc' },
        { ...repository, pulls: [{ ...pr, merged: true }] },
      ),
    ).toBe('merged');
  });

  it('should match the repository name regardless of letter case', () => {
    expect(decide({ ...pr, source: 'Demo/Repo', merged: true })).toBe('merged');
  });
});
