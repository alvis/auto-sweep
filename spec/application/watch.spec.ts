import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { Journal } from '#application/journal';
import { runSession } from '#application/watch';

import {
  createCheckout,
  createPull,
  createSnapshot,
} from '../fixtures/application-evidence';

import type { listCheckouts, removeCheckout } from '#adapters/checkouts';
import type { readHints } from '#adapters/github/hints';
import type { readSnapshot, Snapshot } from '#adapters/github/requests';
import type { Streams } from '#adapters/github/streams';
import type { publish } from '#adapters/host/session';
import type { findRepositories, readOrigin } from '#adapters/repositories';
import type { Screen, SessionParams, WatchControls } from '#application/watch';
import type { WatchEvent } from '#domain/events';

const adapters = vi.hoisted(() => ({
  list: vi.fn<typeof listCheckouts>(),
  remove: vi.fn<typeof removeCheckout>(),
  hints: vi.fn<typeof readHints>(async () => new Map()),
  read: vi.fn<typeof readSnapshot>(),
  find: vi.fn<typeof findRepositories>(),
  origin: vi.fn<typeof readOrigin>(),
  publish: vi.fn<typeof publish>(),
  connect:
    vi.fn<
      (
        wake: (repo: string) => void,
        disconnect: (url: string, repo: string) => void,
      ) => void
    >(),
  subscribe: vi.fn<Streams['subscribe']>(),
  finish: vi.fn<Streams['finish']>(),
  close: vi.fn<Streams['close']>(),
}));

vi.mock(
  '#adapters/checkouts',
  () =>
    ({
      listCheckouts: adapters.list,
      removeCheckout: adapters.remove,
    }) satisfies Partial<typeof import('#adapters/checkouts')>,
);
vi.mock(
  '#adapters/github/hints',
  () =>
    ({ readHints: adapters.hints }) satisfies Partial<
      typeof import('#adapters/github/hints')
    >,
);
vi.mock(
  '#adapters/github/requests',
  () =>
    ({ readSnapshot: adapters.read }) satisfies Partial<
      typeof import('#adapters/github/requests')
    >,
);
vi.mock('#adapters/github/streams', () => ({
  Streams: class implements Pick<
    Streams,
    'size' | 'begin' | 'subscribe' | 'finish' | 'close'
  > {
    public readonly size = 2;
    public readonly subscribe = adapters.subscribe;
    public readonly finish = adapters.finish;
    public readonly close = adapters.close;

    constructor(...callbacks: Parameters<typeof adapters.connect>) {
      adapters.connect(...callbacks);
    }

    public begin(): void {}
  },
}));
vi.mock(
  '#adapters/host/session',
  () =>
    ({ publish: adapters.publish }) satisfies Partial<
      typeof import('#adapters/host/session')
    >,
);
vi.mock(
  '#adapters/repositories',
  () =>
    ({
      findRepositories: adapters.find,
      readOrigin: adapters.origin,
    }) satisfies Partial<typeof import('#adapters/repositories')>,
);

vi.useFakeTimers();

const merged = createSnapshot();
const reopened = createSnapshot({
  pulls: [createPull({ open: true, merged: false })],
});

/** describes the repositories on disk, which a test may change between scans */
type Disk = Map<string, string>;

/**
 * gives every repository one finished checkout
 * @param disk slugs by repository directory
 */
function populate(disk: Disk): void {
  adapters.find.mockImplementation(async function* () {
    yield* disk.keys();
  });
  adapters.origin.mockImplementation(async (root) => disk.get(root));
  adapters.list.mockImplementation(async (root) => [
    createCheckout({ root, path: root + '-topic' }),
  ]);
  adapters.read.mockImplementation(async ({ repo }) =>
    createSnapshot({ repo, pulls: [createPull({ source: repo })] }),
  );
  adapters.remove.mockImplementation(async ({ allowed }) => allowed());
}

/** lets every pending promise settle without moving the clock */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

/**
 * starts a watched session over the given repositories
 * @param options launch settings that differ
 * @returns handles for steering and observing the session
 */
function start(
  options: Partial<SessionParams> & {
    disk?: Disk;
    dryRun?: boolean;
    service?: boolean;
    write?: (record: WatchEvent) => void;
  } = {},
) {
  const {
    disk = new Map([['/code/repo', 'demo/repo']]),
    dryRun = false,
    service = false,
    write = () => undefined,
    once = false,
    ...rest
  } = options;
  populate(disk);
  const events: WatchEvent[] = [];
  const journal = new Journal({ dryRun, service }, (record) => {
    events.push(record);
    write(record);
  });
  const update = vi.fn<Screen['update']>();
  const close = vi.fn<Screen['close']>();
  const open = vi.fn<(controls: WatchControls) => Screen>(() => ({
    update,
    close,
  }));
  const done = runSession({ roots: ['/code'], journal, once, open, ...rest });
  // a session left running would keep its signal listeners for later tests
  onTestFinished(async () => {
    for (const [controls] of open.mock.calls) {
      controls.onQuit();
    }
    await vi.advanceTimersByTimeAsync(0);
  });
  const controls = (): WatchControls => open.mock.lastCall![0];
  const streams = () => {
    const [wake, disconnect] = adapters.connect.mock.lastCall!;

    return { wake, disconnect };
  };
  const names = (): string[] => events.map((record) => record.event);

  return { done, journal, events, names, update, close, controls, streams };
}

/**
 * holds the next GitHub read until the test releases it
 * @returns release step
 */
function holdRead(): (snapshot?: Snapshot) => Promise<void> {
  const gate = Promise.withResolvers<Snapshot>();
  adapters.read.mockImplementationOnce(async () => gate.promise);

  return async (snapshot = merged) => {
    gate.resolve(snapshot);
    await settle();
  };
}

describe('fn:runSession', () => {
  it('should remove finished checkouts in a single scan and then end', async () => {
    const session = start({ once: true });

    await session.done;

    expect(session.names()).toEqual([
      'watch.started',
      'checkout.removed',
      'scan.finished',
      'watch.stopped',
    ]);
    expect(adapters.subscribe).not.toHaveBeenCalled();
    expect(session.close).toHaveBeenCalledOnce();
    expect(adapters.publish).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should exit unsuccessfully when a single scan is incomplete', async () => {
    const previous = process.exitCode;
    onTestFinished(() => {
      process.exitCode = previous;
    });
    const journal = new Journal(
      { dryRun: false, service: false },
      () => undefined,
    );
    adapters.find.mockImplementation(async function* () {
      yield '/code/repo';
    });
    adapters.list.mockRejectedValue(new Error('unreadable'));

    await runSession({ roots: ['/code'], journal, once: true });

    expect(process.exitCode).toBe(1);
  });

  it('should not remove when paused during a scan, even after resuming', async () => {
    const release = holdRead();
    const session = start();
    await settle();

    session.controls().onPause();
    session.controls().onPause();
    await release();

    expect(adapters.remove).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);

    expect(adapters.remove).toHaveBeenCalledOnce();
  });

  it('should keep checkouts for as long as it is paused', async () => {
    const release = holdRead();
    const session = start();
    await settle();

    session.controls().onPause();
    await release();
    await vi.advanceTimersByTimeAsync(1000);

    expect(adapters.remove).not.toHaveBeenCalled();
    expect(session.journal.view.paused).toBe(true);
    expect(session.names()).toContain('watch.paused');

    session.controls().onPause();
    await settle();

    expect(adapters.remove).toHaveBeenCalledOnce();
    expect(session.names()).toContain('watch.resumed');
  });

  it.each([
    ['pausing', (controls: WatchControls) => controls.onPause()],
    ['quitting', (controls: WatchControls) => controls.onQuit()],
  ])(
    'should withdraw permission from a removal in progress when %s',
    async (_, interrupt) => {
      const gate = Promise.withResolvers<void>();
      const verdicts: boolean[] = [];
      const session = start();
      adapters.remove.mockImplementation(async ({ allowed }) => {
        await gate.promise;
        verdicts.push(allowed());

        return false;
      });
      await settle();

      interrupt(session.controls());
      gate.resolve();
      await settle();

      expect(verdicts).toEqual([false]);
    },
  );

  it.each(['SIGTERM', 'SIGINT'] as const)(
    'should finish the scan without removing anything after %s',
    async (signal) => {
      const release = holdRead();
      const session = start();
      await settle();

      process.emit(signal);

      expect(session.close).not.toHaveBeenCalled();

      await release();
      await session.done;

      expect(adapters.remove).not.toHaveBeenCalled();
      expect(session.names()).toEqual(['watch.started', 'watch.stopped']);
      expect(session.journal.view.scanning).toBeUndefined();
    },
  );

  it('should end at once when quit between scans and ignore later requests', async () => {
    const listeners = process.listenerCount('SIGTERM');
    const session = start();
    await settle();

    session.controls().onQuit();
    session.controls().onScan();
    session.streams().wake('demo/repo');
    await session.done;

    expect(adapters.close).toHaveBeenCalled();
    expect(adapters.read).toHaveBeenCalledOnce();
    expect(process.listenerCount('SIGTERM')).toBe(listeners);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should neither listen nor remove when quit while confirming evidence', async () => {
    const gate = Promise.withResolvers<Snapshot>();
    const session = start();
    adapters.read
      .mockImplementationOnce(async () => {
        vi.advanceTimersByTime(10_001);

        return merged;
      })
      .mockImplementationOnce(async () => gate.promise);
    await settle();

    session.controls().onQuit();
    gate.resolve(reopened);
    await session.done;

    expect(adapters.subscribe).not.toHaveBeenCalled();
    expect(adapters.remove).not.toHaveBeenCalled();
  });

  it('should listen to open requests while watching', async () => {
    const session = start();
    adapters.read.mockResolvedValue(reopened);
    await settle();

    expect(adapters.subscribe.mock.calls).toEqual([
      ['/code/repo', 'demo/repo', reopened.pulls[0]],
    ]);
    expect(session.journal.view.streams).toBe(2);
  });

  it('should refresh only the repositories named by events gathered over a second', async () => {
    const session = start({
      disk: new Map([
        ['/code/repo', 'demo/repo'],
        ['/code/other', 'demo/other'],
      ]),
    });
    await settle();
    adapters.list.mockClear();

    session.streams().wake('demo/repo');
    session.streams().wake('demo/repo');
    await vi.advanceTimersByTimeAsync(999);

    expect(adapters.list).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(adapters.list.mock.calls).toEqual([['/code/repo']]);
    expect(adapters.finish.mock.lastCall).toEqual([new Set(['demo/repo'])]);
  });

  it('should follow a running scan with another for events that arrive during it', async () => {
    const release = holdRead();
    const session = start();
    await settle();

    session.streams().wake('demo/repo');
    session.controls().onScan();

    expect(adapters.read).toHaveBeenCalledOnce();

    await release();
    await vi.advanceTimersByTimeAsync(1000);

    expect(adapters.read).toHaveBeenCalledTimes(2);
  });

  it('should scan periodically with reuse unless a refresh is already due', async () => {
    const session = start();
    await vi.advanceTimersByTimeAsync(299_500);
    session.streams().wake('demo/repo');
    await vi.advanceTimersByTimeAsync(500);

    expect(adapters.read).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(300_000);

    expect(adapters.read.mock.calls.map(([params]) => params.reuse)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('should skip the periodic scan while one is still running', async () => {
    holdRead();
    start();

    await vi.advanceTimersByTimeAsync(300_000);

    expect(adapters.read).toHaveBeenCalledOnce();
  });

  it('should keep listeners for repositories whose evidence is incomplete', async () => {
    const disk = new Map([
      ['/code/healthy', 'demo/healthy'],
      ['/code/clone', 'demo/twice'],
      ['/code/broken', 'demo/twice'],
      ['/code/gone', 'demo/gone'],
      ['/code/spare', 'demo/gone'],
      ['/code/silent', 'demo/silent'],
    ]);
    const session = start({ disk });
    await settle();
    const list = adapters.list.getMockImplementation()!;
    adapters.list.mockImplementation(async (root) => {
      if (root === '/code/broken') {
        throw new Error('unreadable');
      }

      return list(root);
    });
    disk.delete('/code/gone');
    const release = holdRead();

    session.controls().onScan();
    await settle();
    // a full scan clears old failures, so the listener has to drop during it
    session.streams().disconnect('https://github.com/x', 'demo/silent');
    await release();

    expect(adapters.finish.mock.lastCall).toEqual([new Set(['demo/healthy'])]);
    expect(session.journal.view.errors).toBe(2);
  });

  it('should report a lost listener and keep its repository under review', async () => {
    const session = start();
    await settle();

    session.streams().disconnect('https://github.com/x', 'demo/repo');

    expect(session.journal.failed('demo/repo')).toBe(true);
    expect(session.events.at(-1)).toEqual(
      expect.objectContaining({
        event: 'error',
        path: 'https://github.com/x',
      }),
    );
  });

  it('should forget repositories that a complete scan no longer finds', async () => {
    const disk = new Map([
      ['/code/repo', 'demo/repo'],
      ['/code/old', 'demo/old'],
    ]);
    const cached: string[][] = [];
    const session = start({ disk });
    adapters.read.mockImplementation(async ({ root, history }) => {
      cached.push([...history!.keys()]);
      history!.set(root, { fingerprint: 'f', fetched: 0, snapshot: reopened });

      return reopened;
    });
    await settle();
    disk.delete('/code/old');
    session.controls().onScan();
    await settle();
    adapters.list.mockClear();
    cached.length = 0;

    session.streams().wake('demo/old');
    await vi.advanceTimersByTimeAsync(1000);
    session.controls().onScan();
    await settle();

    expect(adapters.list.mock.calls).toEqual([['/code/repo']]);
    expect(cached).toEqual([['/code/repo']]);
  });

  it('should publish each heartbeat and a final state for a service', async () => {
    const journal = new Journal(
      { dryRun: true, service: true },
      () => undefined,
    );
    populate(new Map([['/code/repo', 'demo/repo']]));
    const done = runSession({ roots: ['/code'], journal, once: false });
    await settle();
    adapters.publish.mockClear();

    await vi.advanceTimersByTimeAsync(4000);

    expect(adapters.publish).toHaveBeenCalledOnce();

    process.emit('SIGTERM');
    await done;

    expect(adapters.publish).toHaveBeenCalledTimes(2);
    expect(journal.view.activity[0]?.event).toBe('watch.stopped');
  });

  it('should show the repository being scanned on an open screen', async () => {
    const release = holdRead();
    const session = start();
    const seen: Array<string | undefined> = [];
    session.update.mockImplementation((view) => {
      seen.push(view.scanning);
    });
    await release();

    expect(seen).toContain('folders');
  });

  it('should end the session when a scan fails unexpectedly', async () => {
    const session = start({
      write: ({ event }) => {
        if (event === 'scan.finished') {
          throw new Error('broken pipe');
        }
      },
    });

    await expect(session.done).rejects.toEqual(new Error('broken pipe'));
    expect(session.close).toHaveBeenCalledOnce();
    expect(session.names().at(-1)).toBe('watch.stopped');
  });
});
