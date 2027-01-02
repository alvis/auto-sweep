import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { watchRoots } from '#cli/watch';
import { UserError } from '#kernel/errors';

import type { Server } from 'node:net';

import type * as Config from '#adapters/host/config';
import type * as Lock from '#adapters/host/lock';
import type * as SessionFile from '#adapters/host/session';
import type * as Watch from '#application/watch';
import type * as Output from '#cli/output';
import type * as ScreenModule from '#cli/screen';
import type { View } from '#domain/events';

const { acquireLock, release, readSession, runSession, print, openScreen } =
  vi.hoisted(() => ({
    acquireLock: vi.fn<typeof Lock.acquireLock>(),
    release: vi.fn<Server['close']>(),
    readSession: vi.fn<typeof SessionFile.readSession>(),
    runSession: vi.fn<typeof Watch.runSession>(),
    print: vi.fn<typeof Output.print>(),
    openScreen: vi.fn<typeof ScreenModule.openScreen>(),
  }));

vi.mock(
  '#adapters/host/config',
  () => ({ readRoots: () => ['/roots'] }) satisfies Partial<typeof Config>,
);
vi.mock(
  '#adapters/host/lock',
  () => ({ acquireLock }) satisfies Partial<typeof Lock>,
);
vi.mock(
  '#adapters/host/session',
  () => ({ readSession }) satisfies Partial<typeof SessionFile>,
);
vi.mock(
  '#application/watch',
  () => ({ runSession }) satisfies Partial<typeof Watch>,
);
vi.mock('#cli/output', () => ({ print }) satisfies Partial<typeof Output>);
vi.mock(
  '#cli/screen',
  () => ({ openScreen }) satisfies Partial<typeof ScreenModule>,
);

const view: View = {
  rows: [],
  activity: [],
  repos: 0,
  streams: 0,
  errors: 0,
  paused: false,
  dryRun: false,
  service: true,
};

/**
 * pretends to run in a terminal or a pipe
 * @param input whether stdin is a terminal
 * @param output whether stdout is a terminal
 */
function pretendTerminal(input: boolean, output = input): void {
  for (const [stream, isTTY] of [
    [process.stdin, input],
    [process.stdout, output],
  ] as const) {
    const original = Object.getOwnPropertyDescriptor(stream, 'isTTY');
    Object.defineProperty(stream, 'isTTY', {
      value: isTTY,
      configurable: true,
    });
    onTestFinished(() => {
      if (original) {
        Object.defineProperty(stream, 'isTTY', original);
      } else {
        Reflect.deleteProperty(stream, 'isTTY');
      }
    });
  }
}

/** grants cleanup ownership to the command under test */
function grantLock(): void {
  acquireLock.mockResolvedValue({
    close: release,
  } satisfies Partial<Server> as Partial<Server> as Server);
}

/**
 * collects the machine readable records and keeps the exit code local
 * @returns parsed records written so far
 */
function captureRecords(): () => unknown[] {
  const write = vi
    .spyOn(process.stdout, 'write')
    .mockImplementation(() => true);
  onTestFinished(() => {
    process.exitCode = undefined;
  });

  return () => write.mock.calls.map(([line]) => JSON.parse(String(line)));
}

describe('fn:watchRoots', () => {
  it('should carry the preview flag into the session and default to removal', async () => {
    pretendTerminal(false);
    grantLock();

    await watchRoots({ dryRun: true, once: true });
    await watchRoots();

    expect(
      runSession.mock.calls.map(([{ journal, once, roots, open }]) => ({
        dryRun: journal.view.dryRun,
        service: journal.view.service,
        once,
        roots,
        open,
      })),
    ).toEqual(
      [
        { dryRun: true, once: true },
        { dryRun: false, once: false },
      ].map((mode) => ({ ...mode, service: false, roots: ['/roots'] })),
    );
    expect(release).toHaveBeenCalledTimes(2);
  });

  it('should emit JSON lines when either side is not a terminal or when asked', async () => {
    grantLock();
    const records = captureRecords();
    runSession.mockImplementation(async ({ journal }) =>
      journal.emit({ event: 'watch.paused' }),
    );

    for (const [input, output, jsonl] of [
      [false, true, false],
      [true, false, false],
      [true, true, true],
    ] as const) {
      pretendTerminal(input, output);
      await watchRoots({ jsonl });
    }

    expect(records()).toMatchObject(
      Array.from({ length: 3 }, () => ({ event: 'watch.paused' })),
    );
    expect(openScreen).not.toHaveBeenCalled();
  });

  it('should print a readable report for a single scan in a terminal', async () => {
    pretendTerminal(true);
    grantLock();
    runSession.mockImplementation(async ({ journal }) =>
      journal.emit({ event: 'watch.started', dryRun: true, service: false }),
    );

    await watchRoots({ once: true, dryRun: true });

    expect(print.mock.calls.flat()).toContainEqual(
      expect.stringMatching(/nothing will be deleted/i),
    );
  });

  it('should open an owned dashboard for a continuous watch in a terminal', async () => {
    pretendTerminal(true);
    grantLock();
    const controls = {
      onQuit: (): void => undefined,
      onPause: (): void => undefined,
      onScan: (): void => undefined,
    };
    runSession.mockImplementation(async ({ journal, open }) => {
      // a report would print this, and corrupt the dashboard
      journal.emit({ event: 'watch.started', dryRun: false, service: false });
      open?.(controls);
    });

    await watchRoots();

    expect(openScreen.mock.calls).toEqual([
      [
        {
          view: expect.objectContaining({ dryRun: false }),
          attached: false,
          ...controls,
        },
      ],
    ]);
    expect(print).not.toHaveBeenCalled();
  });

  it('should refuse a scripted or one-off run beside another watcher', async () => {
    const records = captureRecords();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    readSession.mockReturnValue({ pid: 1, updated: 0, view });

    pretendTerminal(false);
    await watchRoots();
    const piped = process.exitCode;
    process.exitCode = undefined;
    pretendTerminal(true);
    await watchRoots({ once: true });

    expect([piped, process.exitCode]).toStrictEqual([1, 1]);
    expect(records()).toMatchObject([{ event: 'error' }]);
    expect(error.mock.calls.flat()).toContainEqual(
      expect.stringMatching(/already running/i),
    );
    expect(runSession).not.toHaveBeenCalled();
    expect(openScreen).not.toHaveBeenCalled();
  });

  it('should explain why it cannot watch beside anything but a live service', async () => {
    pretendTerminal(true);

    for (const session of [
      undefined,
      { pid: 1, updated: 0, view: { ...view, service: false } },
      { pid: 1, updated: 0, view: { ...view, stale: true } },
    ]) {
      readSession.mockReturnValue(session);

      // the command line prints this message and exits unsuccessfully
      await expect(watchRoots()).rejects.toThrow(
        expect.objectContaining({
          name: 'UserError',
          message: expect.stringMatching(/already running/i),
        }),
      );
    }

    expect(runSession).not.toHaveBeenCalled();
    expect(openScreen).not.toHaveBeenCalled();
  });

  it('should follow a running service read-only until quit', async () => {
    vi.useFakeTimers();
    pretendTerminal(true);
    const update = vi.fn<Watch.Screen['update']>();
    const close = vi.fn<Watch.Screen['close']>();
    openScreen.mockReturnValue({ update, close });
    const session = { pid: 1, updated: 0, view };
    const scanned = { ...view, repos: 2 };
    readSession
      .mockReturnValueOnce(session)
      .mockReturnValueOnce({ ...session, view: scanned })
      .mockReturnValueOnce({ ...session, view: { ...view, service: false } })
      .mockReturnValueOnce(undefined);

    await watchRoots();
    vi.advanceTimersByTime(3000);
    const [props] = openScreen.mock.lastCall!;
    props.onPause();
    props.onScan();
    props.onQuit();
    vi.advanceTimersByTime(3000);

    expect(props.attached).toBe(true);
    expect(update.mock.calls).toEqual([
      [scanned],
      [{ ...view, stale: true }],
      [{ ...view, stale: true }],
    ]);
    expect(close).toHaveBeenCalledOnce();
    expect(runSession).not.toHaveBeenCalled();
  });

  it('should report failures to machines without leaking unexpected details', async () => {
    pretendTerminal(false);
    grantLock();
    const records = captureRecords();
    runSession
      .mockRejectedValueOnce(new UserError('Run init first.'))
      .mockRejectedValueOnce(new Error('/secret/path'));

    await watchRoots();
    await watchRoots();

    expect(records()).toMatchObject([
      { event: 'error', reason: 'Run init first.' },
      {
        event: 'error',
        reason: expect.not.stringContaining('/secret/path'),
      },
    ]);
    expect(process.exitCode).toBe(1);
    expect(release).toHaveBeenCalledTimes(2);
  });

  it('should rethrow in a terminal and still release ownership', async () => {
    pretendTerminal(true);
    grantLock();
    const failure = new Error('boom');
    runSession.mockRejectedValue(failure);

    await expect(watchRoots()).rejects.toBe(failure);
    expect(release).toHaveBeenCalledOnce();
  });
});
