import { delimiter, resolve } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { findTools, requireLogin } from '#adapters/service/tools';
import { UserError } from '#kernel/errors';

const { accessSync, execFileSync, existsSync } = vi.hoisted(() => ({
  accessSync: vi.fn<(path: string) => void>(),
  execFileSync:
    vi.fn<
      (
        file: string,
        args: string[],
        options: { env: NodeJS.ProcessEnv },
      ) => void
    >(),
  existsSync: vi.fn<(path: string) => boolean>(),
}));

vi.mock('node:fs', () => ({
  accessSync,
  existsSync,
  constants: { X_OK: 1 },
}));
vi.mock('node:child_process', () => ({ execFileSync }));

const install = (platform: NodeJS.Platform, ...installed: string[]): void => {
  vi.stubGlobal(
    'process',
    Object.create(process, { platform: { value: platform } }),
  );
  vi.stubEnv(
    'PATH',
    ['', resolve('/first'), resolve('/second')].join(delimiter),
  );
  existsSync.mockImplementation((path) => installed.includes(path));
};

describe('fn:findTools', () => {
  it('should pin the first absolute match of each tool on PATH', () => {
    const git = resolve('/first', 'git');
    const gh = resolve('/second', 'gh');
    const jj = resolve('/second', 'jj');
    install('linux', git, resolve('/second', 'git'), gh, jj);

    expect(findTools()).toEqual([git, gh, jj]);
  });

  it('should look for executables with their Windows extension', () => {
    const git = resolve('/first', 'git.exe');
    const gh = resolve('/first', 'gh.exe');
    install('win32', git, gh);

    expect(findTools()).toEqual([git, gh]);
  });

  it.each(['git', 'gh'])('should require %s', (missing) => {
    const found = ['git', 'gh', 'jj']
      .filter((name) => name !== missing)
      .map((name) => resolve('/first', name));
    install('linux', ...found);

    expect(findTools).toThrow(UserError);
  });

  it('should find nothing without a PATH', () => {
    install('linux');
    vi.stubEnv('PATH', undefined);

    expect(findTools).toThrow(UserError);
  });

  it('should reject a tool that cannot run', () => {
    install('linux', resolve('/first', 'git'));
    accessSync.mockImplementation(() => {
      throw new Error('EACCES');
    });

    expect(findTools).toThrow(/EACCES/);
  });
});

describe('fn:requireLogin', () => {
  it('should check the stored login without any token from the shell', () => {
    vi.stubEnv('GH_TOKEN', 'a');
    vi.stubEnv('GITHUB_TOKEN', 'b');
    vi.stubEnv('GH_ENTERPRISE_TOKEN', 'c');
    vi.stubEnv('GITHUB_ENTERPRISE_TOKEN', 'd');
    vi.stubEnv('KEPT', 'yes');

    requireLogin('/bin/gh');

    const env = execFileSync.mock.lastCall?.[2].env;
    expect(env).toMatchObject({ KEPT: 'yes' });
    for (const name of [
      'GH_TOKEN',
      'GITHUB_TOKEN',
      'GH_ENTERPRISE_TOKEN',
      'GITHUB_ENTERPRISE_TOKEN',
    ]) {
      expect(env).not.toHaveProperty(name);
    }
    expect(process.env.GH_TOKEN).toBe('a');
  });

  it('should ask the user to sign in when no account is stored', () => {
    execFileSync.mockImplementation(() => {
      throw new Error('exit 1');
    });

    expect(() => requireLogin('/bin/gh')).toThrow(UserError);
  });
});
