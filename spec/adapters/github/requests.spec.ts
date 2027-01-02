import { describe, expect, it, vi } from 'vitest';

import { readSnapshot, unchanged } from '#adapters/github/requests';

import type { History } from '#adapters/github/requests';
import type { Pull } from '#domain/pull-requests';

const run = vi.hoisted(() =>
  vi.fn<(cwd: string, command: string, ...args: string[]) => Promise<string>>(),
);

vi.mock('#adapters/host/process', () => ({ run }));

vi.useFakeTimers();

const repo = 'demo/atlas';
const pull: Pull = {
  number: 3,
  head: 'topic',
  base: 'parent',
  sha: 'abc',
  open: true,
  merged: false,
  source: repo,
  updatedAt: '2026-12-01T00:00:00Z',
};
const hint = { base: 'main', fingerprint: 'one' };
const hints = new Map([[repo, hint]]);

interface Remote {
  base?: string;
  pulls?: Pull[];
  compare?: () => Promise<string>;
}

const serve = ({
  base = 'main',
  pulls = [],
  compare = async () => 'ahead',
}: Remote = {}): void => {
  run.mockImplementation(async (_cwd, _command, ...args) => {
    const endpoint = args[3] ?? '';
    if (endpoint === 'graphql') {
      return '{}';
    }
    if (endpoint.includes('/compare/')) {
      return compare();
    }
    if (endpoint.includes('/pulls')) {
      return pulls.map((value) => JSON.stringify(value)).join('\n');
    }

    return base;
  });
};

const countCalls = (fragment: string): number =>
  run.mock.calls.filter((call) => call.join(' ').includes(fragment)).length;

describe('fn:unchanged', () => {
  it('should confirm a request that matches the inventory', async () => {
    run.mockResolvedValue(JSON.stringify(pull));

    await expect(unchanged('/root', repo, pull)).resolves.toBe(true);
  });

  it.each<Partial<Pull>>([
    { number: 4 },
    { open: false },
    { merged: true },
    { head: 'other' },
    { base: 'other' },
    { sha: 'other' },
    { source: 'fork/atlas' },
    { updatedAt: '2026-12-02T00:00:00Z' },
  ])('should detect a difference in %o', async (change) => {
    run.mockResolvedValue(JSON.stringify({ ...pull, ...change }));

    await expect(unchanged('/root', repo, pull)).resolves.toBe(false);
  });
});

describe('fn:readSnapshot', () => {
  it('should load the default branch and all requests without session history', async () => {
    serve({ pulls: [pull, { ...pull, number: 4 }] });

    const snapshot = await readSnapshot({ root: '/root', repo });

    expect(snapshot).toMatchObject({
      repo,
      base: 'main',
      pulls: [pull, { ...pull, number: 4 }],
    });
    expect(countCalls('graphql')).toBe(0);
    expect(countCalls('--paginate')).toBe(1);
  });

  it.each(['', 'null'])(
    'should refuse evidence when the default branch reads as "%s"',
    async (base) => {
      serve({ base });

      await expect(readSnapshot({ root: '/root', repo })).rejects.toThrow(
        Error,
      );
    },
  );

  it('should skip storing evidence that has no change hint', async () => {
    serve();
    const history = new Map<string, History>();

    const snapshot = await readSnapshot({ root: '/root', repo, history });

    expect(snapshot.pulls).toEqual([]);
    expect(history.size).toBe(0);
    expect(countCalls('graphql')).toBe(1);
  });

  it('should reuse recent evidence while the hint is unchanged', async () => {
    serve();
    const history = new Map<string, History>();
    const params = { root: '/root', repo, history, hints, reuse: true };

    const first = await readSnapshot(params);
    vi.advanceTimersByTime(1_799_999);
    const second = await readSnapshot(params);

    expect(second).toBe(first);
    expect(countCalls('--paginate')).toBe(1);
  });

  it.each([
    ['reuse is not allowed', { reuse: false }, 0],
    [
      'the hint changed',
      { hints: new Map([[repo, { ...hint, fingerprint: 'two' }]]) },
      0,
    ],
    [
      'the origin changed',
      { repo: 'demo/other', hints: new Map([['demo/other', hint]]) },
      0,
    ],
    ['the evidence expired', {}, 1_800_000],
  ])('should fetch again when %s', async (_, change, elapsed) => {
    serve();
    const history = new Map<string, History>();
    const params = { root: '/root', repo, history, hints, reuse: true };

    const first = await readSnapshot(params);
    vi.advanceTimersByTime(elapsed);
    const second = await readSnapshot({ ...params, ...change });

    expect(second).not.toBe(first);
    expect(countCalls('--paginate')).toBe(2);
  });

  it('should forget old evidence when a refresh fails', async () => {
    serve();
    const history = new Map<string, History>();
    await readSnapshot({ root: '/root', repo, history, hints });
    run.mockRejectedValue(new Error('offline'));

    await expect(
      readSnapshot({ root: '/root', repo, history, hints }),
    ).rejects.toThrow(Error);

    expect(history.size).toBe(0);
  });
});

describe('mt:isAncestor', () => {
  it.each([
    ['ahead', true],
    ['identical', true],
    ['behind', false],
    ['diverged', false],
  ])('should read a "%s" comparison as merged=%s', async (status, expected) => {
    serve({ compare: async () => status });
    const { isAncestor } = await readSnapshot({ root: '/root', repo });

    await expect(
      isAncestor({ root: '/root', path: '/w', tip: 'abc', branch: 'topic' }),
    ).resolves.toBe(expected);
  });

  it.each([
    ['is the default branch', { tip: 'zzz', branch: 'main' }],
    ['has the head commit of an open request', { tip: 'abc', branch: 'x' }],
    ['is the head of an open request', { tip: 'zzz', branch: 'topic' }],
    ['is the base of an open request', { tip: 'zzz', branch: 'parent' }],
  ])(
    'should keep a checkout that %s without comparing',
    async (_, checkout) => {
      serve({ pulls: [pull] });
      const { isAncestor } = await readSnapshot({ root: '/root', repo });

      await expect(
        isAncestor({ root: '/root', path: '/w', ...checkout }),
      ).resolves.toBe(false);
      expect(countCalls('/compare/')).toBe(0);
    },
  );

  it('should compare a tip that only closed requests refer to, once', async () => {
    serve({ pulls: [{ ...pull, open: false }] });
    const { isAncestor } = await readSnapshot({ root: '/root', repo });
    const checkout = { root: '/root', path: '/w', tip: 'abc', branch: 'topic' };

    await expect(isAncestor(checkout)).resolves.toBe(true);
    await expect(isAncestor(checkout)).resolves.toBe(true);

    expect(countCalls('/compare/abc...main')).toBe(1);
  });

  it('should report a tip unknown to GitHub as undetermined', async () => {
    serve({
      compare: async () => {
        throw Object.assign(new Error('failed'), { stderr: 'HTTP 404' });
      },
    });
    const { isAncestor } = await readSnapshot({ root: '/root', repo });

    await expect(
      isAncestor({ root: '/root', path: '/w', tip: 'abc' }),
    ).resolves.toBeUndefined();
  });

  it.each([
    Object.assign(new Error('failed'), { stderr: 'HTTP 500' }),
    new Error('no output'),
  ])('should surface "$message" and compare again later', async (failure) => {
    const compare = vi.fn(async () => 'ahead');
    compare.mockRejectedValueOnce(failure);
    serve({ compare });
    const { isAncestor } = await readSnapshot({ root: '/root', repo });
    const checkout = { root: '/root', path: '/w', tip: 'abc' };

    await expect(isAncestor(checkout)).rejects.toBe(failure);
    await expect(isAncestor(checkout)).resolves.toBe(true);
  });
});
