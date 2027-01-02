import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import { resolveExecutable } from '../host/process';

import type { ChildProcess } from 'node:child_process';

/**
 * listens for changes and requests reconciliation on stream attachment
 * @param url GitHub pull request URL
 * @param wake scan scheduler
 * @param attached checks for changes missed before connection
 * @returns long-running GitHub CLI process
 */
export function listen(
  url: string,
  wake: () => void,
  attached: () => void,
): ChildProcess {
  const child = spawn(
    resolveExecutable('gh'),
    [
      'event',
      'listen',
      '--follow',
      '--resource',
      url,
      '--event',
      'com.github.pull_request.state.changed.v1,com.github.pull_request.head.changed.v1',
    ],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GH_HOST: 'github.com' },
    },
  );
  createInterface({ input: child.stdout }).on('line', wake);
  createInterface({ input: child.stderr }).on('line', (line) => {
    if (/\b(listening|attached|connected|reconnected)\b/i.test(line)) {
      attached();
    }
  });

  return child;
}
