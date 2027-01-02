import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import {
  resolveExecutable,
  run,
  runToCompletion,
  setExecutables,
} from '#adapters/host/process';

const { execFile, spawn } = vi.hoisted(() => ({
  execFile: vi.fn(),
  spawn: vi.fn(),
}));

vi.mock('node:child_process', () => ({ execFile, spawn }));

vi.useFakeTimers();

const safeEnvironment = expect.objectContaining({
  GH_HOST: 'github.com',
  GH_PROMPT_DISABLED: '1',
  GIT_TERMINAL_PROMPT: '0',
});

const print = (stdout: string): void => {
  execFile.mockImplementation((...call: unknown[]) => {
    // promisify appends the callback last
    const done = call.at(-1) as (
      error: null,
      result: { stdout: string },
    ) => void;
    done(null, { stdout });
  });
};

const createChild = (): EventEmitter & {
  stderr: PassThrough;
  kill: () => void;
} =>
  Object.assign(new EventEmitter(), {
    stderr: new PassThrough(),
    kill: vi.fn<() => void>(),
  });

describe('fn:setExecutables', () => {
  it('should pin tools by name, ignoring a Windows extension', () => {
    setExecutables(['/opt/bin/pinned', '/opt/bin/windows.EXE']);

    expect(['pinned', 'windows', 'other'].map(resolveExecutable)).toEqual([
      '/opt/bin/pinned',
      '/opt/bin/windows.EXE',
      'other',
    ]);
  });
});

describe('fn:run', () => {
  it.each(['value\n', 'value\r\n', 'value'])(
    'should return %j without its final line ending',
    async (stdout) => {
      print(stdout);

      await expect(run('/repo', 'git', 'status')).resolves.toBe('value');
    },
  );

  it('should keep inner lines and run noninteractively with a time limit', async () => {
    print('a\nb\n\n');

    await expect(run('/repo', 'git', 'log')).resolves.toBe('a\nb\n');

    expect(execFile).toHaveBeenCalledWith(
      'git',
      ['log'],
      expect.objectContaining({
        cwd: '/repo',
        timeout: 60_000,
        env: safeEnvironment,
      }),
      expect.any(Function),
    );
  });
});

describe('fn:runToCompletion', () => {
  it('should detach a deletion and wait for it however long it takes', async () => {
    const child = createChild();
    spawn.mockReturnValue(child);
    const done = vi.fn<() => void>();

    const pending = runToCompletion('/repo', 'git', 'worktree').then(done);
    await vi.advanceTimersByTimeAsync(86_400_000);
    const early = done.mock.calls.length;
    child.emit('close', 0);
    await pending;

    expect(early).toBe(0);
    expect(child.kill).not.toHaveBeenCalled();
    expect(spawn.mock.calls).toEqual([
      [
        'git',
        ['worktree'],
        {
          cwd: '/repo',
          env: safeEnvironment,
          detached: true,
          windowsHide: true,
          stdio: ['ignore', 'ignore', 'pipe'],
        },
      ],
    ]);
  });

  it('should reject a failed command with everything it wrote to stderr', async () => {
    const child = createChild();
    spawn.mockReturnValue(child);

    const pending = expect(
      runToCompletion('/repo', 'git', 'worktree'),
    ).rejects.toMatchObject({ stderr: 'fatal: locked' });
    child.stderr.write('fatal: ');
    child.stderr.write('locked');
    child.emit('close', 128);

    await pending;
  });

  it('should reject when the command cannot start', async () => {
    const child = createChild();
    spawn.mockReturnValue(child);
    const failure = new Error('spawn ENOENT');

    const pending = expect(runToCompletion('/repo', 'git')).rejects.toBe(
      failure,
    );
    child.emit('error', failure);

    await pending;
  });
});
