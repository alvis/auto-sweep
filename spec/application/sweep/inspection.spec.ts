import { describe, expect, it, vi } from 'vitest';

import {
  describeProtection,
  identifyCheckout,
  inspectCheckout,
} from '#application/sweep/inspection';
import { createRemovalQueue } from '#application/sweep/removals';

import {
  createCheckout,
  createPull,
  createSnapshot,
} from '../../fixtures/application-evidence';

import type { removeCheckout } from '#adapters/checkouts';
import type { Snapshot } from '#adapters/github/requests';
import type { Checkout } from '#domain/checkout';

const { remove } = vi.hoisted(() => ({
  remove: vi.fn<typeof removeCheckout>(async () => true),
}));

vi.mock(
  '#adapters/checkouts',
  () =>
    ({ removeCheckout: remove }) satisfies Partial<
      typeof import('#adapters/checkouts')
    >,
);

const checkout = createCheckout();
const merged = createSnapshot();
const reopened = createSnapshot({
  pulls: [createPull({ open: true, merged: false })],
});
const identity = {
  path: '/code/topic',
  repo: 'demo/repo',
  name: 'topic',
  kind: 'Git',
  tip: 'abc',
};

async function inspect(options: {
  target?: Checkout;
  snapshot?: Snapshot;
  latest?: Snapshot;
  dryRun?: boolean;
  allowed?: () => boolean;
}) {
  const {
    target = checkout,
    snapshot = merged,
    latest = snapshot,
    dryRun = false,
    allowed = () => true,
  } = options;

  return inspectCheckout({
    checkout: target,
    snapshot,
    dryRun,
    allowed,
    enqueue: createRemovalQueue(),
    confirm: async () => latest,
  });
}

describe('fn:describeProtection', () => {
  it('should leave an unprotected checkout as a cleanup candidate', () => {
    expect(describeProtection(checkout, 'demo/repo')).toBeUndefined();
  });

  it.each([
    ['locked', 'LOCKED'],
    ['dirty', 'PROTECTED'],
    ['untracked', 'PROTECTED'],
  ] as const)('should keep a %s checkout as %s', (protection, status) => {
    const row = describeProtection(createCheckout({ protection }), 'demo/repo');

    expect(row).toEqual({
      ...identity,
      status,
      reason: expect.any(String),
    });
  });
});

describe('fn:identifyCheckout', () => {
  it('should name a jj workspace by its workspace name', () => {
    const row = identifyCheckout(
      createCheckout({ workspace: 'spare', tip: '' }),
      'demo/repo',
    );

    expect(row).toEqual({
      path: '/code/topic',
      repo: 'demo/repo',
      name: 'spare',
      kind: 'jj',
    });
  });

  it('should name a detached checkout by its folder', () => {
    const detached: Checkout = {
      root: '/code/repo',
      path: '/code/detached',
      tip: 'abc',
    };

    expect(identifyCheckout(detached, 'demo/repo').name).toBe('detached');
  });
});

describe('fn:inspectCheckout', () => {
  it('should remove a finished checkout with permission', async () => {
    const row = await inspect({});

    expect(row).toEqual({
      ...identity,
      pr: 1,
      status: 'REMOVED',
      reason: 'merged',
    });
    expect(remove.mock.calls).toEqual([
      [{ checkout, repository: 'demo/repo', allowed: expect.any(Function) }],
    ]);
  });

  it('should only preview a finished checkout in a dry run', async () => {
    const row = await inspect({ dryRun: true });

    expect(row.status).toBe('PREVIEW');
    expect(remove).not.toHaveBeenCalled();
  });

  it('should keep the checkout when cleanup is suspended before queueing', async () => {
    const row = await inspect({ allowed: () => false });

    expect(row).toEqual(
      expect.objectContaining({
        status: 'PROTECTED',
        reason: 'Cleanup suspended',
      }),
    );
    expect(remove).not.toHaveBeenCalled();
  });

  it('should keep the checkout when cleanup is suspended while queued', async () => {
    const allowed = vi
      .fn<() => boolean>()
      .mockReturnValueOnce(true)
      .mockReturnValue(false);

    const row = await inspect({ allowed });

    expect(row.status).toBe('PROTECTED');
    expect(remove).not.toHaveBeenCalled();
  });

  it('should keep the checkout when its request reopens while queued', async () => {
    const row = await inspect({ latest: reopened });

    expect(row).toEqual({
      ...identity,
      pr: 1,
      status: 'OPEN',
      reason: 'Pull request open',
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it('should keep the checkout when the local recheck refuses removal', async () => {
    remove.mockResolvedValue(false);

    const row = await inspect({});

    expect(row.status).toBe('PROTECTED');
  });

  it('should protect the default branch even with a merged request', async () => {
    const row = await inspect({
      target: createCheckout({ branch: 'main' }),
      snapshot: createSnapshot({ pulls: [createPull({ head: 'main' })] }),
    });

    expect(row).toEqual(
      expect.objectContaining({
        status: 'PROTECTED',
        reason: 'Default branch',
      }),
    );
    expect(remove).not.toHaveBeenCalled();
  });

  it.each([
    [true, 'REMOVED'],
    [false, 'WATCHING'],
    [undefined, 'PROTECTED'],
  ])(
    'should settle a tip without requests when containment is %s as %s',
    async (contained, status) => {
      const row = await inspect({
        snapshot: createSnapshot({
          pulls: [],
          isAncestor: async () => contained,
        }),
      });

      expect(row.status).toBe(status);
    },
  );

  it('should ignore a request from a fork with the same branch name', async () => {
    const row = await inspect({
      snapshot: createSnapshot({
        pulls: [createPull({ source: 'someone/repo', open: true })],
      }),
    });

    expect(row).toEqual({
      ...identity,
      status: 'WATCHING',
      reason: expect.any(String),
    });
  });

  it('should match a detached checkout to the request with its commit', async () => {
    const detached: Checkout = {
      root: '/code/repo',
      path: '/code/detached',
      tip: 'abc',
    };

    const row = await inspect({
      target: detached,
      snapshot: createSnapshot({
        pulls: [createPull({ source: 'Demo/Repo' })],
      }),
    });

    expect(row).toEqual(expect.objectContaining({ pr: 1, status: 'REMOVED' }));
  });

  it('should wait for an open request stacked on the finished one and follow it', async () => {
    const child = createPull({
      number: 2,
      head: 'child',
      base: 'topic',
      sha: 'def',
      open: true,
      merged: false,
    });
    const subscribe = vi.fn<(root: string, repo: string) => void>();

    const row = await inspectCheckout({
      checkout,
      snapshot: createSnapshot({
        pulls: [createPull({ merged: false }), child],
      }),
      dryRun: false,
      allowed: () => true,
      subscribe,
      enqueue: createRemovalQueue(),
      confirm: async () => merged,
    });

    expect(row).toEqual(
      expect.objectContaining({
        status: 'WAITING',
        reason: expect.stringContaining('#2'),
      }),
    );
    expect(subscribe.mock.calls).toEqual([['/code/repo', 'demo/repo', child]]);
    expect(remove).not.toHaveBeenCalled();
  });
});
