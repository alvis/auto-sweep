import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { connect } from 'node:net';
import { promisify } from 'node:util';

import { expect, it, vi } from 'vitest';

import { acquireLock } from '#adapters/host/lock';

import { createFolder } from '../../fixtures/repository';

import type { AddressInfo } from 'node:net';

it('should let one process per user hold the lock until it is released', async (context) => {
  // the lock belongs to the home folder, and a watcher may be running for the real one
  const home = createFolder(context);
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);

  const lock = await acquireLock();
  const { port } = lock!.address() as AddressInfo;

  expect(await acquireLock()).toBeUndefined();
  await expect(bindElsewhere(port)).rejects.toThrow('EADDRINUSE');

  // whoever connects learns nothing
  const socket = connect(port, '127.0.0.1');
  await once(socket, 'close');
  expect(socket.bytesRead).toBe(0);

  lock!.close();
  await once(lock!, 'close');
  const next = await acquireLock();
  expect(next).toBeDefined();
  next!.close();
});

/**
 * tries the same address from another process
 * @param port port held by the lock
 */
async function bindElsewhere(port: number): Promise<void> {
  const script = `require('node:net').createServer().listen({ host: '127.0.0.1', port: ${port}, exclusive: true }, () => process.exit())`;
  await promisify(execFile)(process.execPath, ['--eval', script]);
}
