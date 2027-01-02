import { createServer } from 'node:net';

import { describe, expect, it, vi } from 'vitest';

import { controlService, installService } from '#application/service';
import { UserError } from '#kernel/errors';

import type { readRoots } from '#adapters/host/config';
import type { acquireLock } from '#adapters/host/lock';
import type { manage } from '#adapters/service/manager';
import type {
  deleteSettings,
  isRegistered,
  saveSettings,
} from '#adapters/service/settings';
import type { findTools, requireLogin } from '#adapters/service/tools';

const { roots, lock, run, remove, registered, save, tools, login } = vi.hoisted(
  () => ({
    roots: vi.fn<typeof readRoots>(() => ['/code']),
    lock: vi.fn<typeof acquireLock>(),
    run: vi.fn<typeof manage>(async () => undefined),
    remove: vi.fn<typeof deleteSettings>(),
    registered: vi.fn<typeof isRegistered>(() => false),
    save: vi.fn<typeof saveSettings>(),
    tools: vi.fn<typeof findTools>(() => ['/bin/git', '/bin/gh']),
    login: vi.fn<typeof requireLogin>(),
  }),
);

vi.mock(
  '#adapters/host/config',
  () =>
    ({ readRoots: roots }) satisfies Partial<
      typeof import('#adapters/host/config')
    >,
);
vi.mock(
  '#adapters/host/lock',
  () =>
    ({ acquireLock: lock }) satisfies Partial<
      typeof import('#adapters/host/lock')
    >,
);
vi.mock(
  '#adapters/service/manager',
  () =>
    ({ manage: run }) satisfies Partial<
      typeof import('#adapters/service/manager')
    >,
);
vi.mock(
  '#adapters/service/settings',
  () =>
    ({
      SETTINGS_PATH: '/config/service.json',
      deleteSettings: remove,
      isRegistered: registered,
      saveSettings: save,
    }) satisfies Partial<typeof import('#adapters/service/settings')>,
);
vi.mock(
  '#adapters/service/tools',
  () =>
    ({ findTools: tools, requireLogin: login }) satisfies Partial<
      typeof import('#adapters/service/tools')
    >,
);

const launch = expect.objectContaining({ settings: '/config/service.json' });

/** lets the next lock request succeed with a server that closes at once */
function freeLock(): void {
  const server = createServer();
  vi.spyOn(server, 'close').mockImplementation((done) => {
    done?.();

    return server;
  });
  lock.mockResolvedValue(server);
}

describe('fn:installService', () => {
  it('should warn about permanent deletion before registering a removing watcher', async () => {
    freeLock();
    vi.stubEnv('GH_CONFIG_DIR', '/gh');
    const warn = vi.fn<(message: string) => void>();

    await installService({ dryRun: false, warn });

    expect(warn.mock.calls).toEqual([
      [expect.stringContaining('permanently deletes')],
    ]);
    expect(login.mock.calls).toEqual([['/bin/gh']]);
    expect(save.mock.calls).toEqual([
      [{ tools: ['/bin/git', '/bin/gh'], dryRun: false, ghConfig: '/gh' }],
    ]);
    expect(run.mock.calls).toEqual([['install', launch]]);
  });

  it('should register a dry run without a deletion warning', async () => {
    freeLock();
    const warn = vi.fn<(message: string) => void>();

    await installService({ dryRun: true, warn });

    expect(warn).not.toHaveBeenCalled();
    expect(save.mock.calls).toEqual([
      [expect.objectContaining({ dryRun: true })],
    ]);
  });

  it('should refuse to replace an existing registration and its mode', async () => {
    registered.mockReturnValue(true);

    await expect(
      installService({ dryRun: false, warn: () => undefined }),
    ).rejects.toThrow(UserError);
    expect(save).not.toHaveBeenCalled();
  });

  it('should refuse while another watcher holds the lock', async () => {
    lock.mockResolvedValue(undefined);

    await expect(
      installService({ dryRun: false, warn: () => undefined }),
    ).rejects.toThrow(UserError);
    expect(save).not.toHaveBeenCalled();
  });

  it('should discard the saved settings when registration fails', async () => {
    freeLock();
    run.mockRejectedValue(new Error('denied'));

    await expect(
      installService({ dryRun: true, warn: () => undefined }),
    ).rejects.toEqual(new Error('denied'));
    expect(remove).toHaveBeenCalledOnce();
  });
});

describe('fn:controlService', () => {
  it('should require a registration', async () => {
    await expect(controlService('start')).rejects.toThrow(UserError);
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ['stop', 0],
    ['uninstall', 1],
  ] as const)(
    'should pass %s to the service manager and delete settings %i times',
    async (action, deletions) => {
      registered.mockReturnValue(true);

      await controlService(action);

      expect(run.mock.calls).toEqual([[action, launch]]);
      expect(remove).toHaveBeenCalledTimes(deletions);
    },
  );
});
