import { readSession } from '#adapters/host/session';
import { readSettings } from '#adapters/service/settings';
import { controlService, installService } from '#application/service';

import { print } from './output';

import type { Session } from '#adapters/host/session';
import type { Action } from '#adapters/service/manager';

/**
 * runs a service command and prints its outcome
 * @param action requested operation
 * @param options preview mode at installation
 * @param options.dryRun prevents permanent removal at startup
 */
export async function service(
  action: Action | 'logs' | 'status',
  options: { dryRun?: boolean } = {},
): Promise<void> {
  const session = readSession();
  if (action === 'logs') {
    printLogs(session);

    return;
  }
  if (action === 'status') {
    printStatus(session);

    return;
  }
  if (action === 'install') {
    await installService({
      dryRun: options.dryRun ?? false,
      warn: console.error,
    });
  } else {
    await controlService(action);
  }
  print('Service command completed: ' + action);
}

/**
 * prints the bounded event history, oldest first
 * @param session last published state
 */
function printLogs(session?: Session): void {
  for (const record of session?.view.activity.toReversed() ?? []) {
    print(JSON.stringify(record));
  }
}

/**
 * prints the registration next to the health of its last scan
 * @param session last published state
 */
function printStatus(session?: Session): void {
  const settings = readSettings();
  const state = !settings
    ? 'Not registered'
    : session && !session.view.stale
      ? 'Running'
      : 'Stopped or stale';
  const mode = settings?.dryRun ? 'dry run' : 'auto remove';
  print(settings ? `${state} · ${mode}` : state);
  if (!session) {
    return;
  }
  const { scanned = 'pending', errors } = session.view;
  print(`Last scan: ${scanned} · errors: ${errors}`);
}
