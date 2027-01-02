import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { run } from '#cli/application';

import type * as Config from '#adapters/host/config';
import type * as Lock from '#adapters/host/lock';
import type * as SessionFile from '#adapters/host/session';
import type * as SettingsFile from '#adapters/service/settings';
import type * as Service from '#application/service';
import type * as Watch from '#application/watch';
import type * as Output from '#cli/output';

const { saveRoots, runSession, installService, controlService, print } =
  vi.hoisted(() => ({
    saveRoots: vi.fn<typeof Config.saveRoots>(() => ['/one', '/two']),
    runSession: vi.fn<typeof Watch.runSession>(),
    installService: vi.fn<typeof Service.installService>(),
    controlService: vi.fn<typeof Service.controlService>(),
    print: vi.fn<typeof Output.print>(),
  }));

vi.mock(
  '#adapters/host/config',
  () =>
    ({ saveRoots, readRoots: () => ['/roots'] }) satisfies Partial<
      typeof Config
    >,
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
  '#adapters/service/settings',
  () =>
    ({ readSettings: () => undefined }) satisfies Partial<typeof SettingsFile>,
);
vi.mock(
  '#application/watch',
  () => ({ runSession }) satisfies Partial<typeof Watch>,
);
vi.mock(
  '#application/service',
  () => ({ installService, controlService }) satisfies Partial<typeof Service>,
);
vi.mock('#cli/output', () => ({ print }) satisfies Partial<typeof Output>);

/**
 * lists the mode of every session that was started
 * @returns deletion and scan mode by session
 */
function sessions(): Array<{ dryRun: boolean; once: boolean }> {
  return runSession.mock.calls.map(([{ journal, once }]) => ({
    dryRun: journal.view.dryRun,
    once,
  }));
}

describe('cmd:auto-sweep', () => {
  it('should carry --dry-run from clean and watch into the session', async () => {
    for (const command of ['clean', 'watch']) {
      await run([command, '--dry-run', '--jsonl']);
      await run([command, '--jsonl']);
    }

    expect(sessions()).toStrictEqual([
      { dryRun: true, once: true },
      { dryRun: false, once: true },
      { dryRun: true, once: false },
      { dryRun: false, once: false },
    ]);
  });

  it('should carry --dry-run from service install into the registration', async () => {
    await run(['service', 'install', '--dry-run']);
    await run(['service', 'install']);

    expect(
      installService.mock.calls.map(([{ dryRun }]) => dryRun),
    ).toStrictEqual([true, false]);
  });

  it('should start nothing when the preview flag is misspelled', async () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    onTestFinished(() => {
      process.exitCode = undefined;
    });

    for (const command of [['clean'], ['watch'], ['service', 'install']]) {
      await run([...command, '--dry-rnu']);
    }

    expect(runSession).not.toHaveBeenCalled();
    expect(installService).not.toHaveBeenCalled();
  });

  it('should route each lifecycle command to its action', async () => {
    const actions = ['start', 'stop', 'restart', 'uninstall'];

    for (const action of [...actions, 'status', 'logs']) {
      await run(['service', action]);
    }

    expect(controlService.mock.calls.flat()).toStrictEqual(actions);
    // status reads the registration and logs stays silent without history
    expect(print.mock.calls.flat()).toContainEqual(
      expect.stringMatching(/not registered/i),
    );
  });

  it('should save every given root and confirm the canonical list', async () => {
    await run(['init', 'one', 'two']);

    expect(saveRoots.mock.calls).toEqual([[['one', 'two']]]);
    expect(print.mock.calls).toEqual([[expect.stringContaining('/one /two')]]);
  });
});
