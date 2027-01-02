import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import { Streams } from '#adapters/github/streams';

import type { Pull } from '#domain/pull-requests';

const { listen, unchanged } = vi.hoisted(() => ({
  listen: vi.fn(),
  unchanged: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('#adapters/github/events', () => ({ listen }));
vi.mock('#adapters/github/requests', () => ({ unchanged }));

const pull: Pull = {
  number: 1,
  head: 'topic',
  base: 'main',
  source: 'demo/atlas',
  sha: 'a',
  open: true,
  merged: false,
};

interface Listener {
  child: EventEmitter & { kill: () => void };
  wake: () => void;
  attached: () => void;
}

const watch = (): {
  streams: Streams;
  listeners: Listener[];
  wake: (repo: string) => void;
  disconnect: (url: string, repo: string) => void;
} => {
  const listeners: Listener[] = [];
  listen.mockImplementation(
    (_url: string, wake: () => void, attached: () => void) => {
      const child = Object.assign(new EventEmitter(), {
        kill: vi.fn<() => void>(),
      });
      listeners.push({ child, wake, attached });

      return child;
    },
  );
  const wake = vi.fn<(repo: string) => void>();
  const disconnect = vi.fn<(url: string, repo: string) => void>();

  return {
    streams: new Streams(wake, disconnect),
    listeners,
    wake,
    disconnect,
  };
};

const settle = async (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

describe('cl:Streams', () => {
  it('should keep one listener per request and verify against its latest state', async () => {
    const { streams, listeners } = watch();
    unchanged.mockResolvedValue(true);
    const updated = { ...pull, sha: 'b' };

    streams.subscribe('/root', 'demo/atlas', pull);
    streams.subscribe('/root', 'demo/atlas', updated);
    listeners[0]?.attached();
    await settle();

    expect(streams.size).toBe(1);
    expect(listeners).toHaveLength(1);
    expect(unchanged).toHaveBeenCalledWith('/root', 'demo/atlas', updated);
  });

  it.each([
    ['changed state', async () => false],
    [
      'failed verification',
      async () => {
        throw new Error('offline');
      },
    ],
  ])('should wake the repository after a %s', async (_, verify) => {
    const { streams, listeners, wake } = watch();
    unchanged.mockImplementation(verify);

    streams.subscribe('/root', 'demo/atlas', pull);
    listeners[0]?.attached();
    await settle();

    expect(vi.mocked(wake).mock.calls).toEqual([['demo/atlas']]);
  });

  it('should stay quiet when the attached state still matches', async () => {
    const { streams, listeners, wake } = watch();
    unchanged.mockResolvedValue(true);

    streams.subscribe('/root', 'demo/atlas', pull);
    listeners[0]?.attached();
    await settle();

    expect(wake).not.toHaveBeenCalled();
  });

  it('should report an unexpected close once and allow a new listener', () => {
    const { streams, listeners, disconnect } = watch();
    streams.subscribe('/root', 'demo/atlas', pull);

    listeners[0]?.child.emit('error', new Error('broken'));
    listeners[0]?.child.emit('close');
    const lost = streams.size;
    streams.subscribe('/root', 'demo/atlas', pull);

    expect(listeners[0]?.child.kill).toHaveBeenCalled();
    expect(vi.mocked(disconnect).mock.calls).toEqual([
      ['https://github.com/demo/atlas/pull/1', 'demo/atlas'],
    ]);
    expect(lost).toBe(0);
    expect(streams.size).toBe(1);
  });

  it('should release only unwanted listeners within the verified scope', () => {
    const { streams, listeners, wake, disconnect } = watch();
    streams.subscribe('/a', 'demo/a', pull);
    streams.subscribe('/b', 'demo/b', pull);
    streams.subscribe('/c', 'demo/c', pull);

    streams.begin();
    streams.subscribe('/c', 'demo/c', pull);
    streams.finish(new Set(['demo/a', 'demo/c']));
    const scoped = streams.size;
    listeners[0]?.wake();
    listeners[0]?.child.emit('close');
    streams.finish();

    expect(scoped).toBe(2);
    expect(streams.size).toBe(1);
    expect(listeners[0]?.child.kill).toHaveBeenCalled();
    expect(listeners[1]?.child.kill).toHaveBeenCalled();
    expect(listeners[2]?.child.kill).not.toHaveBeenCalled();
    expect(wake).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
  });

  it('should detach every listener on close without reporting disconnects', () => {
    const { streams, listeners, disconnect } = watch();
    streams.subscribe('/a', 'demo/a', pull);

    streams.close();
    listeners[0]?.child.emit('close');

    expect(streams.size).toBe(0);
    expect(listeners[0]?.child.kill).toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
  });
});
