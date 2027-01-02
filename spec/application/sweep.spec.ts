import { describe, expect, it, vi } from 'vitest';

import { Journal } from '#application/journal';
import { sweep } from '#application/sweep';

import {
  createCheckout,
  createPull,
  createSnapshot,
} from '../fixtures/application-evidence';

import type { listCheckouts, removeCheckout } from '#adapters/checkouts';
import type { readHints } from '#adapters/github/hints';
import type { History, readSnapshot } from '#adapters/github/requests';
import type { findRepositories, readOrigin } from '#adapters/repositories';
import type { SweepParams } from '#application/sweep';

const { list, remove, hints, read, find, origin } = vi.hoisted(() => ({
  list: vi.fn<typeof listCheckouts>(),
  remove: vi.fn<typeof removeCheckout>(async () => true),
  hints: vi.fn<typeof readHints>(async () => new Map()),
  read: vi.fn<typeof readSnapshot>(),
  find: vi.fn<typeof findRepositories>(),
  origin: vi.fn<typeof readOrigin>(async () => 'demo/repo'),
}));

vi.mock(
  '#adapters/checkouts',
  () =>
    ({ listCheckouts: list, removeCheckout: remove }) satisfies Partial<
      typeof import('#adapters/checkouts')
    >,
);
vi.mock(
  '#adapters/github/hints',
  () =>
    ({ readHints: hints }) satisfies Partial<
      typeof import('#adapters/github/hints')
    >,
);
vi.mock(
  '#adapters/github/requests',
  () =>
    ({ readSnapshot: read }) satisfies Partial<
      typeof import('#adapters/github/requests')
    >,
);
vi.mock(
  '#adapters/repositories',
  () =>
    ({ findRepositories: find, readOrigin: origin }) satisfies Partial<
      typeof import('#adapters/repositories')
    >,
);

vi.useFakeTimers();

const checkout = createCheckout();
const merged = createSnapshot();
const reopened = createSnapshot({
  pulls: [createPull({ open: true, merged: false })],
});

/**
 * prepares one repository holding a finished checkout
 * @param overrides scan settings that differ
 * @returns parameters for a removing scan
 */
function prepare(overrides: Partial<SweepParams> = {}): SweepParams {
  find.mockImplementation(async function* () {
    yield '/code/repo';
  });
  list.mockResolvedValue([checkout]);
  read.mockResolvedValue(merged);

  return {
    roots: ['/code'],
    journal: new Journal({ dryRun: false, service: false }, () => undefined),
    allowed: () => true,
    ...overrides,
  };
}

function statuses(journal: Journal): string[] {
  journal.finish();

  return journal.view.rows.map((row) => row.status);
}

describe('fn:sweep', () => {
  it('should remove a finished checkout and count its repository', async () => {
    const register = vi.fn<(root: string, repo: string) => void>();
    const params = prepare({ register });

    await sweep(params);

    expect(params.journal.view.repos).toBe(1);
    expect(register.mock.calls).toEqual([['/code/repo', 'demo/repo']]);
    expect(remove).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledOnce();
  });

  it('should keep the checkout when a slow scan finds its request reopened', async () => {
    const params = prepare();
    read
      .mockImplementationOnce(async () => {
        vi.advanceTimersByTime(10_001);

        return merged;
      })
      .mockResolvedValue(reopened);

    await sweep(params);

    expect(remove).not.toHaveBeenCalled();
    expect(statuses(params.journal)).toEqual(['OPEN']);
  });

  it('should confirm evidence carried over from an earlier scan before removing', async () => {
    const history = new Map<string, History>([
      ['/code/repo', { fingerprint: 'f', fetched: 0, snapshot: merged }],
    ]);
    const params = prepare({ history, reuse: true });
    read.mockResolvedValueOnce(merged).mockResolvedValue(reopened);

    await sweep(params);

    expect(hints.mock.calls).toEqual([[process.cwd(), ['demo/repo']]]);
    expect(remove).not.toHaveBeenCalled();
  });

  it('should keep a protected checkout without asking GitHub', async () => {
    const params = prepare();
    list.mockResolvedValue([createCheckout({ protection: 'dirty' })]);

    await sweep(params);

    expect(read).not.toHaveBeenCalled();
    expect(statuses(params.journal)).toEqual(['PROTECTED']);
  });

  it('should date checkouts by their stack and forget dates that disappear', async () => {
    const dated = createPull({ updatedAt: '2026-01-02T00:00:00Z' });
    const other = createCheckout({
      path: '/code/other',
      branch: 'other',
      tip: 'zzz',
      protection: 'locked',
    });
    const params = prepare({ trackActivity: true });
    list.mockResolvedValue([checkout, other]);
    read.mockResolvedValue(createSnapshot({ pulls: [dated] }));
    params.journal.activityByPath.set(other.path, 1);

    await sweep(params);

    expect([...params.journal.activityByPath]).toEqual([]);
  });

  it('should record the activity of a kept checkout', async () => {
    const params = prepare({ trackActivity: true });
    list.mockResolvedValue([createCheckout({ protection: 'locked' })]);
    read.mockResolvedValue(
      createSnapshot({
        pulls: [createPull({ updatedAt: '2026-01-02T00:00:00Z' })],
      }),
    );

    await sweep(params);

    expect([...params.journal.activityByPath]).toEqual([
      ['/code/topic', Date.parse('2026-01-02T00:00:00Z')],
    ]);
  });

  it('should skip a repository without linked checkouts', async () => {
    const params = prepare();
    list.mockResolvedValue([]);

    await sweep(params);

    expect(origin).not.toHaveBeenCalled();
    expect(params.journal.view.repos).toBe(0);
  });

  it('should skip a repository without a GitHub origin', async () => {
    const params = prepare();
    origin.mockResolvedValue(undefined);

    await sweep(params);

    expect(read).not.toHaveBeenCalled();
  });

  it('should skip a scoped repository whose origin changed', async () => {
    const params = prepare({
      scope: new Map([['/code/repo', 'demo/previous']]),
    });

    await sweep(params);

    expect(find).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it('should read only the scoped repositories without recounting them', async () => {
    const params = prepare({ scope: new Map([['/code/repo', 'demo/repo']]) });

    await sweep(params);

    expect(find).not.toHaveBeenCalled();
    expect(params.journal.view.repos).toBe(0);
    expect(remove).toHaveBeenCalledOnce();
  });

  it('should keep the checkouts of a repository that cannot be read', async () => {
    const params = prepare();
    read.mockRejectedValue(new Error('offline'));

    await sweep(params);

    expect(remove).not.toHaveBeenCalled();
    expect(params.journal.failed('/code/repo')).toBe(true);
  });

  it('should report a failed removal and still remove the next checkout', async () => {
    const other = createCheckout({ path: '/code/other' });
    const params = prepare();
    list.mockResolvedValue([checkout, other]);
    remove.mockRejectedValueOnce(new Error('busy'));

    await sweep(params);

    expect(remove).toHaveBeenCalledTimes(2);
    expect(params.journal.failed('/code/repo')).toBe(true);
    expect(statuses(params.journal)).toEqual(['ERROR']);
    expect(
      params.journal.view.activity.filter(
        (item) => item.event === 'checkout.removed',
      ),
    ).toEqual([expect.objectContaining({ path: '/code/other' })]);
  });

  it('should not start a repository once stopped', async () => {
    const params = prepare({ stopped: () => true });
    find.mockImplementation(async function* () {
      yield '/code/repo';
    });

    await sweep({
      ...params,
      scope: new Map([['/code/repo', 'demo/repo']]),
    });

    expect(list).not.toHaveBeenCalled();
  });

  it('should not read GitHub when stopped while listing checkouts', async () => {
    const stopped = vi.fn<() => boolean>(() => false);
    const progress = vi.fn<(name: string) => void>();
    const params = prepare({
      stopped,
      progress,
      scope: new Map([['/code/repo', 'demo/repo']]),
    });
    list.mockImplementation(async () => {
      stopped.mockReturnValue(true);

      return [checkout];
    });

    await sweep(params);

    expect(read).not.toHaveBeenCalled();
    expect(progress.mock.calls).toEqual([['/code/repo']]);
  });

  it('should not inspect candidates when stopped while reading GitHub', async () => {
    const stopped = vi.fn<() => boolean>(() => false);
    const params = prepare({ stopped });
    read.mockImplementation(async () => {
      stopped.mockReturnValue(true);

      return merged;
    });

    await sweep(params);

    expect(remove).not.toHaveBeenCalled();
    expect(params.journal.view.rows).toEqual([]);
  });

  it('should name a repository still being read and then the folder search', async () => {
    const progress = vi.fn<(name: string) => void>();
    const gate = Promise.withResolvers<void>();
    const params = prepare({ progress });
    find.mockImplementation(async function* () {
      yield '/code/slow';
      yield '/code/fast';
    });
    list.mockImplementation(async (root) => {
      if (root === '/code/slow') {
        await gate.promise;
      }

      return [];
    });

    const scanning = sweep(params);
    await vi.advanceTimersByTimeAsync(0);
    gate.resolve();
    await scanning;

    expect(progress.mock.calls).toEqual([
      ['/code/slow'],
      ['/code/fast'],
      ['/code/slow'],
      ['folders'],
    ]);
  });
});
