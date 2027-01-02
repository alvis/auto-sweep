import { delimiter, dirname, join } from 'node:path';

import { describe, expect, it, onTestFinished, vi } from 'vitest';

import type * as NodeFs from 'node:fs';

import type * as Config from '#adapters/host/config';
import type * as Lock from '#adapters/host/lock';
import type * as HostProcess from '#adapters/host/process';
import type * as SessionFile from '#adapters/host/session';
import type * as Watch from '#application/watch';

const { readFileSync, setExecutables, runSession } = vi.hoisted(() => ({
  readFileSync: vi.fn<typeof NodeFs.readFileSync>(),
  setExecutables: vi.fn<typeof HostProcess.setExecutables>(),
  runSession: vi.fn<typeof Watch.runSession>(),
}));

vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<typeof NodeFs>()),
  readFileSync,
}));
vi.mock(
  '#adapters/host/process',
  () => ({ setExecutables }) satisfies Partial<typeof HostProcess>,
);
vi.mock(
  '#adapters/host/config',
  () => ({ readRoots: () => ['/roots'] }) satisfies Partial<typeof Config>,
);
vi.mock(
  '#adapters/host/lock',
  () =>
    ({
      acquireLock: async () => {
        type Server = NonNullable<Awaited<ReturnType<typeof Lock.acquireLock>>>;

        return {
          close: vi.fn<Server['close']>(),
        } satisfies Partial<Server> as Partial<Server> as Server;
      },
    }) satisfies Partial<typeof Lock>,
);
vi.mock(
  '#adapters/host/session',
  () =>
    ({ readSession: () => undefined }) satisfies Partial<typeof SessionFile>,
);
vi.mock(
  '#application/watch',
  () => ({ runSession }) satisfies Partial<typeof Watch>,
);

const settings = join('home', 'config', 'auto-sweep', 'service.json');
const tools = [join('opt', 'git', 'git'), join('opt', 'gh', 'gh')];

/**
 * launches the worker as the service manager would
 * @param argument settings path on the command line
 * @param content settings file content
 */
async function launch(argument?: string, content?: object): Promise<void> {
  const { argv } = process;
  process.argv = ['node', 'worker.js', ...(argument ? [argument] : [])];
  onTestFinished(() => {
    process.argv = argv;
  });
  // the worker rewrites these, so stub them to have them restored
  vi.stubEnv('PATH', 'login-path');
  vi.stubEnv('XDG_CONFIG_HOME', undefined);
  vi.stubEnv('GH_CONFIG_DIR', undefined);
  readFileSync.mockReturnValue(JSON.stringify(content));
  vi.resetModules();
  await import('#worker');
}

describe('service worker', () => {
  it('should run the registered mode after restoring the login environment', async () => {
    for (const dryRun of [true, false]) {
      await launch(settings, { dryRun, tools, ghConfig: 'gh-config' });
    }

    expect(
      runSession.mock.calls.map(([{ journal, once }]) => ({
        dryRun: journal.view.dryRun,
        service: journal.view.service,
        once,
      })),
    ).toStrictEqual(
      [true, false].map((dryRun) => ({ dryRun, service: true, once: false })),
    );
    expect(setExecutables.mock.calls).toEqual([[tools], [tools]]);
    // read by name because Windows spells the enumerated key differently
    expect([
      process.env.XDG_CONFIG_HOME,
      process.env.PATH,
      process.env.GH_CONFIG_DIR,
    ]).toStrictEqual([
      dirname(dirname(settings)),
      [...tools.map((tool) => dirname(tool)), 'login-path'].join(delimiter),
      'gh-config',
    ]);
  });

  it('should leave the GitHub configuration alone when none was registered', async () => {
    await launch(settings, { dryRun: true, tools });

    expect(process.env.GH_CONFIG_DIR).toBeUndefined();
    expect(runSession).toHaveBeenCalledOnce();
  });

  it('should refuse to start without a settings path', async () => {
    await expect(launch()).rejects.toThrow('Missing service settings');
    expect(runSession).not.toHaveBeenCalled();
  });

  it('should refuse a registration that does not state its mode', async () => {
    for (const content of [{ tools }, { tools, dryRun: 'true' }]) {
      await expect(launch(settings, content)).rejects.toThrow(
        'Invalid service mode',
      );
    }
    expect(runSession).not.toHaveBeenCalled();
  });
});
