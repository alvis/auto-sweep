import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  deleteSettings,
  isRegistered,
  readSettings,
  saveSettings,
  SETTINGS_PATH,
} from '#adapters/service/settings';

const fs = vi.hoisted(() => ({
  existsSync: vi.fn<(path: string) => boolean>(),
  readFileSync: vi.fn<(path: string) => string>(),
  unlinkSync: vi.fn<(path: string) => void>(),
  writeFileSync:
    vi.fn<(path: string, data: string, options: { flag: string }) => void>(),
}));

vi.mock('node:fs', () => fs);
vi.mock('#adapters/host/config', () => ({ CONFIG_DIRECTORY: '/config' }));

const settings = { dryRun: true, tools: ['/bin/git'] };

const createDisk = (): Map<string, string> => {
  const files = new Map<string, string>();
  fs.existsSync.mockImplementation((path) => files.has(path));
  fs.readFileSync.mockImplementation((path) => files.get(path)!);
  fs.unlinkSync.mockImplementation((path) => {
    files.delete(path);
  });
  fs.writeFileSync.mockImplementation((path, data, { flag }) => {
    if (flag === 'wx' && files.has(path)) {
      throw Object.assign(new Error('exists'), { code: 'EEXIST' });
    }
    files.set(path, data);
  });

  return files;
};

describe('fn:saveSettings', () => {
  it('should register once and never replace an existing registration', () => {
    const files = createDisk();

    saveSettings(settings);

    expect(() => saveSettings({ ...settings, dryRun: false })).toThrow(
      /exists/,
    );
    expect([...files.keys()]).toEqual([join('/config', 'service.json')]);
    expect(readSettings()).toEqual(settings);
  });
});

describe('fn:readSettings', () => {
  it('should report no settings without a registration', () => {
    createDisk();

    expect(readSettings()).toBeUndefined();
  });
});

describe('fn:isRegistered', () => {
  it('should count a damaged file as registered so it can be removed', () => {
    createDisk().set(SETTINGS_PATH, '{');

    expect(isRegistered()).toBe(true);
  });
});

describe('fn:deleteSettings', () => {
  it('should release the registration', () => {
    createDisk();
    saveSettings(settings);

    deleteSettings();

    expect(isRegistered()).toBe(false);
  });
});
