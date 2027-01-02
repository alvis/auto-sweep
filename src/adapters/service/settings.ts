import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { CONFIG_DIRECTORY } from '../host/config';

/** contains only explicit paths and mode, never the login environment */
export interface Settings {
  dryRun: boolean;
  tools: string[];
  ghConfig?: string;
}

/** marks the service as registered for as long as the file exists */
export const SETTINGS_PATH = join(CONFIG_DIRECTORY, 'service.json');

/**
 * checks for a registration without reading it, so a damaged one can still be removed
 * @returns whether a service is registered
 */
export function isRegistered(): boolean {
  return existsSync(SETTINGS_PATH);
}

/**
 * reads the saved launch mode
 * @returns settings, or undefined when no service is registered
 */
export function readSettings(): Settings | undefined {
  if (!isRegistered()) {
    return;
  }

  return JSON.parse(readFileSync(SETTINGS_PATH, 'utf8'));
}

/**
 * reserves the registration without replacing an existing one
 * @param settings verified tools and launch mode
 */
export function saveSettings(settings: Settings): void {
  writeFileSync(SETTINGS_PATH, JSON.stringify(settings), {
    mode: 0o600,
    flag: 'wx',
  });
}

/** releases the registration */
export function deleteSettings(): void {
  unlinkSync(SETTINGS_PATH);
}
