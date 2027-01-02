import {
  existsSync,
  mkdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  readFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { run } from '../host/process';

import { LABEL, renderRegistration } from './registration';

import type { Launch } from './registration';

/** actions that change the native user job */
export type Action = 'install' | 'start' | 'stop' | 'restart' | 'uninstall';
const UNIT = 'auto-sweep.service';

/**
 * controls a user job without shell interpolation or administrator privileges
 * @param action lifecycle operation
 * @param launch stable program paths
 */
export async function manage(action: Action, launch: Launch): Promise<void> {
  const { platform } = process;
  const registration = renderRegistration(platform, launch);
  if (platform === 'win32') {
    await manageTask(action, registration);

    return;
  }
  const path =
    platform === 'darwin'
      ? join(homedir(), 'Library', 'LaunchAgents', LABEL + '.plist')
      : join(dirname(launch.settings), '..', 'systemd', 'user', UNIT);
  const control = platform === 'darwin' ? manageAgent : manageUnit;
  if (action !== 'install') {
    await control(action, path);

    return;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, registration, { flag: 'wx', mode: 0o600 });
  try {
    await control(action, path);
  } catch (error) {
    if (existsSync(path) && readFileSync(path, 'utf8') === registration) {
      unlinkSync(path);
    }
    throw error;
  }
}

/**
 * controls a Windows scheduled task owned by the signed-in user
 * @param action requested transition
 * @param registration script that creates the task
 */
async function manageTask(action: Action, registration: string): Promise<void> {
  const operations = {
    install: registration,
    start: 'Start-ScheduledTask -TaskName $name',
    stop: 'Stop-ScheduledTask -TaskName $name',
    restart:
      'Stop-ScheduledTask -TaskName $name; Start-ScheduledTask -TaskName $name',
    uninstall:
      'Stop-ScheduledTask -TaskName $name; Unregister-ScheduledTask -TaskName $name -Confirm:$false',
  };
  const script = `$ErrorActionPreference = 'Stop'
$name = 'auto-sweep-' + [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
${operations[action]}`;
  await run(
    homedir(),
    'powershell.exe',
    '-NonInteractive',
    '-NoProfile',
    '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64'),
  );
}

/**
 * controls a systemd user unit
 * @param action requested transition
 * @param path unit file
 */
async function manageUnit(action: Action, path: string): Promise<void> {
  const control = async (...args: string[]): Promise<string> =>
    run(homedir(), 'systemctl', '--user', ...args);
  if (action === 'install') {
    await control('daemon-reload');
    await control('enable', '--now', UNIT);
  } else if (action === 'uninstall') {
    await control('disable', '--now', UNIT);
    rmSync(path, { force: true });
    await control('daemon-reload');
  } else {
    await control(action, UNIT);
  }
}

/**
 * controls a launchd agent, which may be registered but not loaded
 * @param action requested transition
 * @param path property list
 */
async function manageAgent(action: Action, path: string): Promise<void> {
  const domain = 'gui/' + process.getuid!();
  const target = domain + '/' + LABEL;
  const control = async (...args: string[]): Promise<string> =>
    run(homedir(), 'launchctl', ...args);
  if (action === 'install' || action === 'start') {
    await control('enable', target);
    await control('bootstrap', domain, path);

    return;
  }
  if (action === 'restart') {
    if (!(await isLoaded(control('kickstart', '-k', target)))) {
      await control('bootstrap', domain, path);
    }

    return;
  }
  if (await isLoaded(control('print', target))) {
    await control('bootout', target);
  }
  if (action === 'uninstall') {
    rmSync(path, { force: true });
  }
}

/**
 * tells a missing launchd job apart from a failing command
 * @param command pending command that addresses the job
 * @returns whether launchd knew the job
 */
async function isLoaded(command: Promise<string>): Promise<boolean> {
  try {
    await command;

    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      /could not find service|no such process/i.test(error.message)
    ) {
      return false;
    }
    throw error;
  }
}
