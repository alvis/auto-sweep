import { join, resolve } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { CONFIG_DIRECTORY, readRoots, saveRoots } from '#adapters/host/config';
import { UserError } from '#kernel/errors';

const fs = vi.hoisted(() => ({
  mkdirSync: vi.fn(),
  readFileSync: vi.fn<() => string>(),
  realpathSync: vi.fn<(path: string) => string>(),
  statSync: vi.fn<(path: string) => { isDirectory: () => boolean }>(),
  writeFileSync: vi.fn<(path: string, data: string) => void>(),
}));

vi.mock('node:fs', () => fs);
vi.mock('node:os', () => ({ homedir: () => '/home/alex' }));

const code = resolve('/code');
const work = resolve('/work');
const file = join(CONFIG_DIRECTORY, 'roots.json');

const disk = (isDirectory: boolean): void => {
  fs.realpathSync.mockImplementation((path) => resolve('/', path));
  fs.statSync.mockReturnValue({ isDirectory: () => isDirectory });
};

describe('config directory', () => {
  it.each([
    ['/custom', resolve('/custom', 'auto-sweep')],
    ['', resolve('/home/alex', '.config', 'auto-sweep')],
  ])(
    'should resolve XDG_CONFIG_HOME "%s" to its folder',
    async (value, expected) => {
      vi.stubEnv('XDG_CONFIG_HOME', value);
      vi.resetModules();

      const loaded = await import('#adapters/host/config');

      expect(loaded.CONFIG_DIRECTORY).toBe(expected);
    },
  );
});

describe('fn:saveRoots', () => {
  it('should save each canonical folder once', () => {
    disk(true);

    const saved = saveRoots(['/code', '/work', '/code/../code']);

    expect(saved).toEqual([code, work]);
    expect(fs.writeFileSync.mock.calls).toEqual([
      [file, JSON.stringify([code, work], null, 2) + '\n', { mode: 0o600 }],
    ]);
  });

  it('should keep the saved list when a folder cannot be opened', () => {
    fs.realpathSync.mockImplementation(() => {
      throw new Error('ENOENT');
    });

    expect(() => saveRoots(['/missing'])).toThrow(UserError);
    expect(fs.writeFileSync).not.toHaveBeenCalled();
  });

  it('should keep the saved list when a path is not a folder', () => {
    disk(false);

    expect(() => saveRoots(['/code'])).toThrow(UserError);
    expect(fs.writeFileSync).not.toHaveBeenCalled();
  });
});

describe('fn:readRoots', () => {
  it('should return the saved absolute folders', () => {
    fs.readFileSync.mockReturnValue(JSON.stringify([code, work]));

    expect(readRoots()).toEqual([code, work]);
  });

  it('should explain how to set up when nothing was saved', () => {
    fs.readFileSync.mockImplementation(() => {
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    });

    expect(readRoots).toThrow(UserError);
    expect(readRoots).toThrow(/auto-sweep init/);
  });

  it.each([
    ['unreadable JSON', '{'],
    ['not a list', '{}'],
    ['an empty list', '[]'],
    ['a non-text entry', '[1]'],
    ['a relative folder', JSON.stringify([code, 'code'])],
  ])('should refuse to scan with %s', (_, content) => {
    fs.readFileSync.mockReturnValue(content);

    expect(readRoots).toThrow(UserError);
    expect(readRoots).toThrow(/to replace them/);
  });
});
