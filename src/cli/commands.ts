import { buildCommand, buildRouteMap } from '@stricli/core';

import { saveRoots } from '#adapters/host/config';

import { print } from './output';
import { service } from './service';
import { watchRoots } from './watch';

const init = buildCommand({
  func: (_: object, ...paths: string[]): void =>
    print(['Configured roots:', ...saveRoots(paths)].join(' ')),
  parameters: {
    positional: {
      kind: 'array',
      minimum: 1,
      parameter: {
        brief: 'Trusted repository or parent folder',
        parse: String,
        placeholder: 'path',
      },
    },
  },
  docs: { brief: 'Replace the list of trusted repository roots' },
});

const flags = {
  jsonl: {
    kind: 'boolean',
    optional: true,
    brief: 'Emit one JSON object per line instead of text',
  },
  dryRun: {
    kind: 'boolean',
    optional: true,
    brief: 'Show eligible checkouts without deleting them',
  },
} as const;

const clean = buildCommand({
  func: async (options: { jsonl?: boolean; dryRun?: boolean }): Promise<void> =>
    watchRoots({ ...options, once: true }),
  parameters: { flags },
  docs: {
    brief:
      'Permanently remove finished checkouts now, including ignored files, then exit',
  },
});

const watch = buildCommand({
  func: async (options: { jsonl?: boolean; dryRun?: boolean }): Promise<void> =>
    watchRoots(options),
  parameters: { flags },
  docs: {
    brief:
      'Keep running and permanently remove checkouts as they finish, including ignored files',
  },
});
const lifecycle = (
  action: 'start' | 'stop' | 'restart' | 'uninstall' | 'status' | 'logs',
  brief: string,
): ReturnType<typeof buildCommand> =>
  buildCommand({
    func: async (): Promise<void> => service(action),
    parameters: {},
    docs: { brief },
  });
const services = buildRouteMap({
  docs: { brief: 'Manage the per-user login watcher' },
  routes: {
    install: buildCommand({
      func: async (options: { dryRun?: boolean }): Promise<void> =>
        service('install', options),
      parameters: {
        flags: {
          dryRun: {
            kind: 'boolean',
            optional: true,
            brief: 'Register in preview mode without removals',
          },
        },
      },
      docs: {
        brief:
          'Register and start at login. Deletes eligible checkouts unless --dry-run is set.',
      },
    }),
    start: lifecycle('start', 'Start the installed watcher'),
    stop: lifecycle('stop', 'Stop the watcher'),
    restart: lifecycle('restart', 'Restart the watcher'),
    status: lifecycle('status', 'Show registration and last scan'),
    logs: lifecycle('logs', 'Print recent JSONL events'),
    uninstall: lifecycle(
      'uninstall',
      'Stop and unregister while preserving roots',
    ),
  },
});

/** routes every auto-sweep command and its help */
export const commandRoutes = buildRouteMap({
  routes: { init, clean, watch, service: services },
  docs: { brief: 'Sweep finished Git worktrees and jj workspaces' },
});
