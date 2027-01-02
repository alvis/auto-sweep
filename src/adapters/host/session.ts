import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { CONFIG_DIRECTORY } from './config';

import type { View } from '#domain/events';

/** ties each private status file to the process that refreshed it */
export interface Session {
  pid: number;
  updated: number;
  view: View;
}

const SNAPSHOT = join(CONFIG_DIRECTORY, 'session.json');
const STALE_AFTER = 15_000;

/**
 * atomically replaces the private snapshot so readers never see partial JSON
 * @param view live inventory and recent activity
 */
export function publish(view: View): void {
  mkdirSync(CONFIG_DIRECTORY, { recursive: true, mode: 0o700 });
  const temporary = SNAPSHOT + '.' + process.pid + '.tmp';
  writeFileSync(
    temporary,
    JSON.stringify({ pid: process.pid, updated: Date.now(), view }),
    { mode: 0o600 },
  );
  renameSync(temporary, SNAPSHOT);
}

/**
 * marks expired or stopped sessions explicitly so readers cannot mistake them for live state
 * @returns last published status when present
 */
export function readSession(): Session | undefined {
  try {
    const session: Session = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
    session.view.stale =
      Date.now() - session.updated > STALE_AFTER ||
      session.view.activity[0]?.event === 'watch.stopped';
    if (!session.view.stale) {
      try {
        process.kill(session.pid, 0);
      } catch {
        session.view.stale = true;
      }
    }

    return session;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return;
    }
    throw Error('Cannot read watcher status', { cause: error });
  }
}
