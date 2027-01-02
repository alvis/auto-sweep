import { fileURLToPath } from 'node:url';

import { readRoots } from '#adapters/host/config';
import { acquireLock } from '#adapters/host/lock';
import { manage } from '#adapters/service/manager';
import {
  deleteSettings,
  isRegistered,
  saveSettings,
  SETTINGS_PATH,
} from '#adapters/service/settings';
import { findTools, requireLogin } from '#adapters/service/tools';
import { UserError } from '#kernel/errors';

import type { Action } from '#adapters/service/manager';
import type { Launch } from '#adapters/service/registration';

/** chooses the launch mode and who hears about its consequence */
export interface InstallParams {
  dryRun: boolean;
  warn: (message: string) => void;
}

const LAUNCH: Launch = {
  node: process.execPath,
  worker: fileURLToPath(new URL('../worker.js', import.meta.url)),
  settings: SETTINGS_PATH,
};

/**
 * registers the watcher only after every prerequisite of a login job holds
 * @param params launch mode and warning channel
 * @throws {UserError} when a service or watcher already exists
 */
export async function installService(params: InstallParams): Promise<void> {
  const { dryRun, warn } = params;
  if (isRegistered()) {
    throw new UserError('Already registered. Uninstall before changing mode.');
  }
  readRoots();
  const lock = await acquireLock();
  if (!lock) {
    throw new UserError(
      'Stop the current watcher before installing a service.',
    );
  }
  await new Promise<void>((resolve) => lock.close(() => resolve()));
  const tools = findTools();
  requireLogin(tools[1]!);
  if (!dryRun) {
    warn(
      'Automatic removal permanently deletes eligible checkouts including ignored files.',
    );
  }
  saveSettings({ tools, dryRun, ghConfig: process.env.GH_CONFIG_DIR });
  try {
    await manage('install', LAUNCH);
  } catch (error) {
    deleteSettings();
    throw error;
  }
}

/**
 * changes the state of a registered service
 * @param action requested transition
 * @throws {UserError} when no service is registered
 */
export async function controlService(
  action: Exclude<Action, 'install'>,
): Promise<void> {
  if (!isRegistered()) {
    throw new UserError(
      'No service registration found. Run "auto-sweep service install" first.',
    );
  }
  await manage(action, LAUNCH);
  if (action === 'uninstall') {
    deleteSettings();
  }
}
