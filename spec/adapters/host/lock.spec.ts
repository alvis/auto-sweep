import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import { acquireLock } from '#adapters/host/lock';

const { createServer, homedir } = vi.hoisted(() => ({
  createServer:
    vi.fn<(connect: (socket: { destroy: () => void }) => void) => object>(),
  homedir: vi.fn(() => '/home/alex'),
}));

vi.mock('node:net', () => ({ createServer }));
vi.mock('node:os', () => ({ homedir }));

interface Binding {
  host: string;
  port: number;
  exclusive: boolean;
}

const serve = (
  failure?: NodeJS.ErrnoException,
): { bindings: Binding[]; server: EventEmitter } => {
  const bindings: Binding[] = [];
  const server = Object.assign(new EventEmitter(), {
    listen: (binding: Binding, ready: () => void) => {
      bindings.push(binding);
      if (failure) {
        server.emit('error', failure);
      } else {
        ready();
      }
    },
  });
  createServer.mockReturnValue(server);

  return { bindings, server };
};

describe('fn:acquireLock', () => {
  it('should hold an exclusive loopback port that is stable per home folder', async () => {
    const { bindings, server } = serve();

    await expect(acquireLock()).resolves.toBe(server);
    await acquireLock();
    homedir.mockReturnValue('/home/sam');
    await acquireLock();

    const [first, second, other] = bindings;
    expect(first).toMatchObject({ host: '127.0.0.1', exclusive: true });
    expect(second).toEqual(first);
    expect(other?.port).not.toBe(first?.port);
    expect(first?.port).toBeGreaterThanOrEqual(16_384);
    expect(first?.port).toBeLessThan(32_768);
  });

  it('should drop every connection because the port carries no protocol', async () => {
    serve();
    const destroy = vi.fn<() => void>();

    await acquireLock();
    createServer.mock.lastCall?.[0]({ destroy });

    expect(destroy).toHaveBeenCalled();
  });

  it('should report an occupied lock', async () => {
    serve(Object.assign(new Error('busy'), { code: 'EADDRINUSE' }));

    await expect(acquireLock()).resolves.toBeUndefined();
  });

  it('should fail on any other binding error instead of assuming ownership', async () => {
    const failure = Object.assign(new Error('denied'), { code: 'EACCES' });
    serve(failure);

    await expect(acquireLock()).rejects.toBe(failure);
  });
});
