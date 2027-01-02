import { PassThrough } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import { listen } from '#adapters/github/events';

const spawn = vi.hoisted(() => vi.fn());

vi.mock('node:child_process', () => ({ spawn }));
vi.mock(import('#adapters/host/process'), () => ({
  resolveExecutable: (command: string) => '/pinned/' + command,
}));

const url = 'https://github.com/demo/atlas/pull/7';

const start = (): {
  stdout: PassThrough;
  stderr: PassThrough;
  wake: () => void;
  attached: () => void;
} => {
  const streams = { stdout: new PassThrough(), stderr: new PassThrough() };
  spawn.mockReturnValue(streams);
  const wake = vi.fn<() => void>();
  const attached = vi.fn<() => void>();
  listen(url, wake, attached);

  return { ...streams, wake, attached };
};

describe('fn:listen', () => {
  it('should follow one pull request on github.com with the pinned CLI', () => {
    start();

    expect(spawn).toHaveBeenCalledWith(
      '/pinned/gh',
      expect.arrayContaining(['--follow', '--resource', url]),
      expect.objectContaining({
        env: expect.objectContaining({ GH_HOST: 'github.com' }),
      }),
    );
  });

  it('should wake on every notification line', async () => {
    const { stdout, wake, attached } = start();

    stdout.write('one\ntwo\n');

    await vi.waitFor(() => expect(wake).toHaveBeenCalledTimes(2));
    expect(attached).not.toHaveBeenCalled();
  });

  it('should report attachment only for connection messages', async () => {
    const { stderr, wake, attached } = start();

    stderr.end(
      'retrying\nListening for events\nReconnected\nconnectedness unknown\n',
    );

    await vi.waitFor(() => expect(stderr.readableEnded).toBe(true));
    expect(attached).toHaveBeenCalledTimes(2);
    expect(wake).not.toHaveBeenCalled();
  });
});
