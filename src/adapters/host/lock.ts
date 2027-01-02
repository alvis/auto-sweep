import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { homedir } from 'node:os';

import type { Server } from 'node:net';

/** starts below the ranges that systems hand out to outgoing connections */
const PORT_BASE = 16_384;
const PORT_COUNT = 16_384;

/**
 * holds a kernel-owned exclusive loopback binding with no data protocol
 * @returns lock handle or undefined when already occupied
 */
export async function acquireLock(): Promise<Server | undefined> {
  const hash = createHash('sha256').update(homedir()).digest().readUInt16BE();
  const server = createServer((socket) => socket.destroy());

  return new Promise((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        resolve(undefined);
      } else {
        reject(error);
      }
    });
    server.listen(
      {
        host: '127.0.0.1',
        port: PORT_BASE + (hash % PORT_COUNT),
        exclusive: true,
      },
      () => resolve(server),
    );
  });
}
