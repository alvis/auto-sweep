import { describe, expect, it, vi } from 'vitest';

import { service } from '#cli/service';

import type * as SessionFile from '#adapters/host/session';
import type * as SettingsFile from '#adapters/service/settings';
import type * as Application from '#application/service';
import type * as Output from '#cli/output';
import type { View } from '#domain/events';

const { readSession, readSettings, installService, controlService, print } =
  vi.hoisted(() => ({
    readSession: vi.fn<typeof SessionFile.readSession>(),
    readSettings: vi.fn<typeof SettingsFile.readSettings>(),
    installService: vi.fn<typeof Application.installService>(),
    controlService: vi.fn<typeof Application.controlService>(),
    print: vi.fn<typeof Output.print>(),
  }));

vi.mock(
  '#adapters/host/session',
  () => ({ readSession }) satisfies Partial<typeof SessionFile>,
);
vi.mock(
  '#adapters/service/settings',
  () => ({ readSettings }) satisfies Partial<typeof SettingsFile>,
);
vi.mock(
  '#application/service',
  () =>
    ({ installService, controlService }) satisfies Partial<typeof Application>,
);
vi.mock('#cli/output', () => ({ print }) satisfies Partial<typeof Output>);

const view: View = {
  rows: [],
  activity: [
    { event: 'watch.stopped', v: 1, sequence: 2, at: 'later' },
    { event: 'watch.paused', v: 1, sequence: 1, at: 'earlier' },
  ],
  repos: 0,
  streams: 0,
  errors: 2,
  paused: false,
  dryRun: false,
  service: true,
};
const session = { pid: 1, updated: 0, view };

describe('fn:service', () => {
  it('should register preview mode only when asked for it', async () => {
    await service('install', { dryRun: true });
    await service('install');

    expect(installService.mock.calls).toEqual(
      [true, false].map((dryRun) => [{ dryRun, warn: console.error }]),
    );
    expect(controlService).not.toHaveBeenCalled();
  });

  it('should hand other actions to the service controller', async () => {
    await service('uninstall');

    expect(controlService.mock.calls).toEqual([['uninstall']]);
    expect(installService).not.toHaveBeenCalled();
    expect(print).toHaveBeenCalledOnce();
  });

  it('should print history oldest first', async () => {
    readSession.mockReturnValue(session);

    await service('logs');

    expect(print.mock.calls.map(([line]) => JSON.parse(line))).toEqual(
      view.activity.toReversed(),
    );
  });

  it('should print nothing without any history', async () => {
    await service('logs');

    expect(print).not.toHaveBeenCalled();
    expect(controlService).not.toHaveBeenCalled();
  });

  it('should report registration, mode and the last scan', async () => {
    const cases = [
      { settings: undefined, last: undefined },
      { settings: { dryRun: true, tools: [] }, last: session },
      {
        settings: { dryRun: false, tools: [] },
        last: { ...session, view: { ...view, stale: true, scanned: 'noon' } },
      },
      { settings: { dryRun: false, tools: [] }, last: undefined },
    ];

    for (const { settings, last } of cases) {
      readSettings.mockReturnValue(settings);
      readSession.mockReturnValue(last);
      await service('status');
    }

    expect(print.mock.calls.flat()).toEqual(
      [
        /not registered/i,
        /running.*dry run/i,
        /last scan: pending.*errors: 2/i,
        /stale.*auto remove/i,
        /last scan: noon/i,
        /stopped.*auto remove/i,
      ].map((pattern) => expect.stringMatching(pattern)),
    );
  });
});
