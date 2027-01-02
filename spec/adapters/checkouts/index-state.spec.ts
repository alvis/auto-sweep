import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { hasHiddenChanges } from '#adapters/checkouts/index-state';

import { createRun, createSandbox } from '../../fixtures/checkouts';

import type { run } from '#adapters/host/process';

const host = vi.hoisted(() => ({
  run: vi.fn<typeof run>(),
  resolveExecutable: (command: string): string => command,
}));
const child = vi.hoisted(() => {
  const stdin = {
    on: vi.fn<(event: string, listener: (error: Error) => void) => void>(),
    end: vi.fn<(input: string) => void>(),
  };
  const execute = vi.fn<() => unknown>();

  return { stdin, execute };
});

vi.mock(
  '#adapters/host/process',
  () => host satisfies Partial<typeof import('#adapters/host/process')>,
);
// promisify picks up the custom implementation, as it does for the real execFile
vi.mock('node:child_process', () => ({
  execFile: Object.assign(() => undefined, {
    [Symbol.for('nodejs.util.promisify.custom')]: child.execute,
  }),
}));

const HASH = 'c'.repeat(40);
/** what git output decoding leaves behind for undecodable bytes */
const UNDECODABLE = 'file' + String.fromCodePoint(0xff_fd);
const entry = (tag: string, name: string, mode = '100644'): string =>
  `${tag} ${mode} ${HASH} 0\t${name}\0`;

/**
 * makes the sparse rule check answer with the given output
 * @param stdout paths the rules would include
 * @param stderr warnings from git
 */
function answerRules(stdout: string, stderr: string): void {
  child.execute.mockReturnValue(
    Object.assign(Promise.resolve({ stdout, stderr }), {
      child: { stdin: child.stdin },
    }),
  );
}

describe('fn:hasHiddenChanges', () => {
  it('should trust ordinary entries that Git status already checks', async (context) => {
    const path = createSandbox(context);
    host.run.mockImplementation(createRun({ index: entry('H', 'absent') }));

    expect(await hasHiddenChanges(path)).toBe(false);
  });

  it.for(['h', 'S', 's'])(
    'should accept an unchanged %s entry',
    async (tag, context) => {
      const path = createSandbox(context);
      writeFileSync(join(path, 'file'), 'same');
      host.run.mockImplementation(
        createRun({ index: entry(tag, 'file'), hash: HASH }),
      );

      expect(await hasHiddenChanges(path)).toBe(false);
    },
  );

  it.for(['h', 'S'])(
    'should detect an edit behind a %s entry',
    async (tag, context) => {
      const path = createSandbox(context);
      writeFileSync(join(path, 'file'), 'edited');
      host.run.mockImplementation(
        createRun({ index: entry(tag, 'file'), hash: 'd'.repeat(40) }),
      );

      expect(await hasHiddenChanges(path)).toBe(true);
    },
  );

  it.for([
    ['an unmerged entry', `M 100644 ${HASH} 2\tfile\0`],
    ['a hidden link entry', entry('h', 'file', '120000')],
    ['a name that is not valid UTF-8', entry('h', UNDECODABLE)],
    ['a changed executable bit', entry('h', 'file', '100755')],
  ])('should refuse to verify %s', async ([, index], context) => {
    const path = createSandbox(context);
    writeFileSync(join(path, 'file'), 'same');
    writeFileSync(join(path, UNDECODABLE), 'same');
    host.run.mockImplementation(createRun({ index, hash: HASH }));

    expect(await hasHiddenChanges(path)).toBe(true);
  });

  it('should detect a file replaced by a directory', async (context) => {
    const path = createSandbox(context);
    mkdirSync(join(path, 'file'));
    host.run.mockImplementation(
      createRun({ index: entry('S', 'file'), hash: HASH }),
    );

    expect(await hasHiddenChanges(path)).toBe(true);
  });

  it.for(['h', 's'])(
    'should detect a deleted %s entry',
    async (tag, context) => {
      const path = createSandbox(context);
      host.run.mockImplementation(
        createRun({ index: entry(tag, 'file'), sparse: 'true' }),
      );

      expect(await hasHiddenChanges(path)).toBe(true);
    },
  );

  it('should detect a missing skip-worktree file outside a sparse checkout', async (context) => {
    const path = createSandbox(context);
    host.run.mockImplementation(createRun({ index: entry('S', 'file') }));

    expect(await hasHiddenChanges(path)).toBe(true);
  });

  it('should accept missing files that the sparse rules exclude', async (context) => {
    const path = createSandbox(context);
    answerRules('', '');
    host.run.mockImplementation(
      createRun({
        index: entry('S', 'a/one') + entry('S', 'b/two'),
        sparse: 'true',
      }),
    );

    expect(await hasHiddenChanges(path)).toBe(false);
    expect(child.stdin.end.mock.calls).toEqual([['a/one\0b/two\0']]);
  });

  it.for([
    ['includes a missing file', 'file\0', ''],
    ['warns', '', 'warning: unreadable rules'],
  ])(
    'should keep the checkout when the sparse rule check %s',
    async ([, stdout, stderr], context) => {
      const path = createSandbox(context);
      host.run.mockImplementation(
        createRun({ index: entry('S', 'file'), sparse: 'true' }),
      );
      answerRules(stdout!, stderr!);

      expect(await hasHiddenChanges(path)).toBe(true);
    },
  );

  it('should keep the checkout when the rule check cannot receive every name', async (context) => {
    const path = createSandbox(context);
    answerRules('', '');
    host.run.mockImplementation(
      createRun({ index: entry('S', 'file'), sparse: 'true' }),
    );
    child.stdin.on.mockImplementation((_, listener) =>
      listener(new Error('EPIPE')),
    );

    expect(await hasHiddenChanges(path)).toBe(true);
  });
});
