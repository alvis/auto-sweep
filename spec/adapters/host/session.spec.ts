import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { publish, readSession } from '#adapters/host/session';

import type { View, WatchEvent } from '#domain/events';

const fs = vi.hoisted(() => ({
  mkdirSync: vi.fn(),
  readFileSync: vi.fn<(path: string) => string>(),
  renameSync: vi.fn<(from: string, to: string) => void>(),
  writeFileSync: vi.fn<(path: string, data: string) => void>(),
}));

vi.mock('node:fs', () => fs);
vi.mock('#adapters/host/config', () => ({ CONFIG_DIRECTORY: '/config' }));

vi.useFakeTimers();
vi.setSystemTime(1_000_000);

const snapshot = join('/config', 'session.json');
const view: View = {
  rows: [],
  activity: [],
  repos: 1,
  streams: 0,
  paused: false,
  dryRun: false,
  service: false,
  errors: 0,
};

const createDisk = (): Map<string, string> => {
  const files = new Map<string, string>();
  fs.writeFileSync.mockImplementation((path, data) => {
    files.set(path, data);
  });
  fs.renameSync.mockImplementation((from, to) => {
    files.set(to, files.get(from)!);
    files.delete(from);
  });
  fs.readFileSync.mockImplementation((path) => files.get(path)!);

  return files;
};

const alive = (): void => {
  vi.spyOn(process, 'kill').mockReturnValue(true);
};

describe('fn:publish', () => {
  it('should replace the snapshot through a private temporary file', () => {
    const files = createDisk();

    publish(view);

    expect([...files.keys()]).toEqual([snapshot]);
    expect(JSON.parse(files.get(snapshot)!)).toEqual({
      pid: process.pid,
      updated: 1_000_000,
      view,
    });
    expect(fs.writeFileSync).toHaveBeenCalledWith(
      expect.not.stringMatching(/session\.json$/),
      expect.any(String),
      { mode: 0o600 },
    );
  });
});

describe('fn:readSession', () => {
  it('should mark a freshly published live session as current', () => {
    createDisk();
    alive();
    publish(view);
    vi.advanceTimersByTime(15_000);

    expect(readSession()?.view.stale).toBe(false);
  });

  it('should mark an expired session as stale', () => {
    createDisk();
    alive();
    publish(view);
    vi.advanceTimersByTime(15_001);

    expect(readSession()?.view.stale).toBe(true);
  });

  it('should mark a stopped watcher as stale', () => {
    createDisk();
    alive();
    const stopped: WatchEvent = {
      event: 'watch.stopped',
      v: 1,
      at: '2026-12-01T00:00:00Z',
      sequence: 1,
    };

    publish({ ...view, activity: [stopped] });

    expect(readSession()?.view.stale).toBe(true);
  });

  it('should mark a session whose process is gone as stale', () => {
    createDisk();
    vi.spyOn(process, 'kill').mockImplementation(() => {
      throw new Error('ESRCH');
    });

    publish(view);

    expect(readSession()?.view.stale).toBe(true);
  });

  it('should report no session when none was published', () => {
    fs.readFileSync.mockImplementation(() => {
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    });

    expect(readSession()).toBeUndefined();
  });

  it('should keep the cause of a damaged snapshot', () => {
    fs.readFileSync.mockReturnValue('{');

    expect(readSession).toThrow(
      expect.objectContaining({ cause: expect.any(SyntaxError) }),
    );
  });
});
