import { readRoots } from '#adapters/host/config';
import { acquireLock } from '#adapters/host/lock';
import { readSession } from '#adapters/host/session';
import { Journal } from '#application/journal';
import { runSession } from '#application/watch';
import { UserError } from '#kernel/errors';

import { print } from './output';
import { createReport } from './report';
import { openScreen } from './screen';

import type { Session } from '#adapters/host/session';
import type { WatchEvent } from '#domain/events';

/** determines presentation and whether removals are enabled */
export interface WatchOptions {
  once?: boolean;
  dryRun?: boolean;
  jsonl?: boolean;
  service?: boolean;
}

const REFRESH_INTERVAL = 1000;
const OCCUPIED =
  'Watcher already running or lock unavailable. Use auto-sweep service status.';

/**
 * reserves cleanup ownership or attaches a read-only terminal to an existing service
 * @param options command flags
 */
export async function watchRoots(options: WatchOptions = {}): Promise<void> {
  const jsonl =
    options.jsonl === true || !process.stdin.isTTY || !process.stdout.isTTY;
  const interactive = !jsonl && !options.once;
  const report =
    jsonl || interactive
      ? undefined
      : createReport({ info: print, problem: console.error });
  const write = (record: WatchEvent): void => {
    if (jsonl) {
      process.stdout.write(JSON.stringify(record) + '\n');
    } else {
      report?.(record);
    }
  };
  const journal = new Journal(
    { dryRun: options.dryRun ?? false, service: options.service ?? false },
    write,
  );
  const lock = await acquireLock();
  if (!lock) {
    const session = readSession();
    if (interactive && session?.view.service && !session.view.stale) {
      attach(session);

      return;
    }
    if (interactive) {
      throw new UserError(OCCUPIED);
    }
    journal.emit({ event: 'error', reason: OCCUPIED });
    process.exitCode = 1;

    return;
  }
  try {
    const roots = readRoots();
    await runSession({
      roots,
      journal,
      once: !!options.once,
      open: interactive
        ? (controls) =>
            openScreen({ view: journal.view, attached: false, ...controls })
        : undefined,
    });
  } catch (error) {
    const reason =
      error instanceof UserError
        ? error.message
        : 'Watcher failed. Check local configuration and permissions.';
    if (!jsonl) {
      throw error;
    }
    journal.emit({ event: 'error', reason });
    process.exitCode = 1;
  } finally {
    lock.close();
  }
}

/**
 * reads service snapshots without accepting mutation commands
 * @param session initial live service state
 */
function attach(session: Session): void {
  const close = (): void => {
    clearInterval(timer);
    screen.close();
  };
  const screen = openScreen({
    view: session.view,
    attached: true,
    onQuit: close,
    onPause: () => undefined,
    onScan: () => undefined,
  });
  const timer = setInterval(() => {
    const latest = readSession();
    screen.update(
      latest?.view.service ? latest.view : { ...session.view, stale: true },
    );
  }, REFRESH_INTERVAL);
}
