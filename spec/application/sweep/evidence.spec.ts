import { describe, expect, it, vi } from 'vitest';

import { createConfirmation } from '#application/sweep/evidence';

import { createSnapshot } from '../../fixtures/application-evidence';

import type { readSnapshot } from '#adapters/github/requests';

const { read } = vi.hoisted(() => ({ read: vi.fn<typeof readSnapshot>() }));

vi.mock(
  '#adapters/github/requests',
  () =>
    ({ readSnapshot: read }) satisfies Partial<
      typeof import('#adapters/github/requests')
    >,
);

vi.useFakeTimers();

const source = { root: '/code/repo', repo: 'demo/repo' };
const initial = createSnapshot();
const fresh = createSnapshot({ pulls: [] });

describe('fn:createConfirmation', () => {
  it('should reuse evidence that is at most ten seconds old', async () => {
    const confirm = createConfirmation(source, initial, Date.now());
    vi.advanceTimersByTime(10_000);

    await expect(confirm()).resolves.toBe(initial);
    expect(read).not.toHaveBeenCalled();
  });

  it('should share one new read once the evidence is older than ten seconds', async () => {
    read.mockResolvedValue(fresh);
    const confirm = createConfirmation(source, initial, Date.now());
    vi.advanceTimersByTime(10_001);

    await expect(Promise.all([confirm(), confirm()])).resolves.toEqual([
      fresh,
      fresh,
    ]);
    expect(read.mock.calls).toEqual([[source]]);
  });

  it('should read again when the refreshed evidence ages too', async () => {
    read.mockResolvedValue(fresh);
    const confirm = createConfirmation(source, initial, Date.now());
    vi.advanceTimersByTime(10_001);
    await confirm();
    vi.advanceTimersByTime(10_001);

    await confirm();

    expect(read.mock.calls).toEqual([[source], [source]]);
  });

  it('should read again at once for evidence that predates the scan', async () => {
    read.mockResolvedValue(fresh);
    const confirm = createConfirmation(source, initial, 0);

    await expect(confirm()).resolves.toBe(fresh);
  });

  it('should not fall back to aged evidence when the new read fails', async () => {
    read.mockRejectedValue(new Error('offline'));
    const confirm = createConfirmation(source, initial, 0);

    await expect(confirm()).rejects.toEqual(new Error('offline'));
    await expect(confirm()).rejects.toEqual(new Error('offline'));
  });
});
