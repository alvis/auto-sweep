import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { hasUntrackedFiles } from '#adapters/checkouts/untracked';

import { createSandbox, TIP } from '../../fixtures/checkouts';

interface Options {
  env: NodeJS.ProcessEnv;
}
type Execute = (
  command: string,
  args: string[],
  options: Options,
) => Promise<{ stdout: string; stderr: string }>;

const child = vi.hoisted(() => ({
  execute: vi.fn<Execute>(async () => ({ stdout: '', stderr: '' })),
}));

vi.mock('#adapters/host/process', () => ({
  resolveExecutable: (command: string): string => command,
}));
// promisify picks up the custom implementation, as it does for the real execFile
vi.mock('node:child_process', () => ({
  execFile: Object.assign(() => undefined, {
    [Symbol.for('nodejs.util.promisify.custom')]: child.execute,
  }),
}));

/**
 * answers git and records where each temporary index was placed
 * @param listing output of the untracked file listing
 * @param stderr warnings from the listing
 * @returns index paths in call order
 */
function answerGit(listing: string, stderr = ''): string[] {
  const indexes: string[] = [];
  child.execute.mockImplementation(async (_, args, { env }) => {
    const index = env.GIT_INDEX_FILE!;
    indexes.push(index);
    writeFileSync(index, '');
    const listed = args.includes('ls-files');

    return { stdout: listed ? listing : '', stderr: listed ? stderr : '' };
  });

  return indexes;
}

describe('fn:hasUntrackedFiles', () => {
  it.for([
    ['report files outside the parent tree', 'notes\0', true],
    ['report a fully tracked workspace as clean', '', false],
  ] as const)('should %s', async ([, listing, expected], context) => {
    const path = createSandbox(context);
    const store = join(path, 'store');
    const indexes = answerGit(listing);

    expect(await hasUntrackedFiles(path, store, TIP)).toBe(expected);
    // the owning index stays untouched and the temporary one is discarded
    expect(indexes.map((index) => index.startsWith(store))).toEqual([
      false,
      false,
    ]);
    expect(indexes.map((index) => existsSync(dirname(index)))).toEqual([
      false,
      false,
    ]);
  });

  it('should compare against the verified parent of the given workspace', async (context) => {
    const path = createSandbox(context);
    const store = join(path, 'store');
    const target = ['--git-dir=' + store, '--work-tree=' + path];

    await hasUntrackedFiles(path, store, TIP);

    expect(child.execute.mock.calls.map(([, args]) => args)).toEqual([
      [...target, 'read-tree', TIP],
      [
        ...target,
        'ls-files',
        '--others',
        '--exclude-standard',
        '--exclude=/.jj/',
        '-z',
      ],
    ]);
  });

  it('should fail and clean up when Git could not inspect every file', async (context) => {
    const path = createSandbox(context);
    const indexes = answerGit('', 'warning: could not open directory');

    await expect(
      hasUntrackedFiles(path, join(path, 'store'), TIP),
    ).rejects.toThrow(Error);
    expect(indexes.map((index) => existsSync(dirname(index)))).toEqual([
      false,
      false,
    ]);
  });

  it('should refuse to inspect without an absolute Git store', async (context) => {
    const path = createSandbox(context);

    await expect(hasUntrackedFiles(path, '', TIP)).rejects.toThrow(Error);
    expect(child.execute).not.toHaveBeenCalled();
  });
});
