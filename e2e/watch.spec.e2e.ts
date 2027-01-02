import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { expect, it } from 'vitest';

import { CLI, createFixture } from './fixtures/repository';

it('should recheck a reconnect, merge bursts and leave unrelated repositories alone', async (t) => {
  const { dir, env, git, path, root, run, state } = createFixture(t);
  git('worktree', 'add', '-b', 'topic', path);
  state(true);
  const other = join(dir, 'other');
  run('git', 'clone', root, other);
  run(
    'git',
    '-C',
    other,
    'remote',
    'set-url',
    'origin',
    'git@github.com:demo/other.git',
  );
  run(
    'git',
    '-C',
    other,
    'worktree',
    'add',
    '-b',
    'unrelated',
    join(dir, 'sibling'),
  );
  run(process.execPath, CLI, 'init', root, other);
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/sh
cd "$XDG_CONFIG_HOME" || exit 1
case "$*" in
 *"event listen"*)
    echo "Listening for events" >&2
    while [ ! -f trigger ]; do sleep .05; done
    touch changed
    echo "Connected" >&2
    echo '{}'; echo '{}'
    exec sleep 20;;
 *"/pulls/1"*) echo attach >> calls; if [ -f changed ]; then cat closed; else cat state; fi;;
 *"demo/other/pulls?"*) echo other >> calls;;
 *"/pulls?"*) echo history >> calls; if [ -f changed ]; then cat closed; else cat state; fi;;
 *"/compare/"*) echo diverged;;
 *) echo main;;
esac
`,
  );
  const child = spawn(process.execPath, [CLI, 'watch', '--dry-run'], {
    cwd: dir,
    env,
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  const calls = (): string => readFileSync(join(dir, 'calls'), 'utf8');
  try {
    for (let i = 0; i < 100 && !output.includes('scan.finished'); i++) {
      await delay(100);
    }
    await delay(1300);
    expect(output.match(/scan.finished/g)?.length).toBe(1);
    expect(calls()).toMatch(/attach/);
    writeFileSync(join(dir, 'trigger'), '');
    for (let i = 0; i < 100 && !output.includes('checkout.would_remove'); i++) {
      await delay(100);
    }
    expect(output).toMatch(/checkout.would_remove/);
    expect(calls().match(/other/g)?.length).toBe(1);
    expect(calls().match(/history/g)?.length).toBe(2);
    expect(calls().match(/attach/g)?.length).toBe(2);
    expect(output).not.toMatch(/checkout.gone/);
    expect(existsSync(path)).toBe(true);
  } finally {
    child.kill();
  }
});

it('should catch a merge during attachment even without a delivered event', async (t) => {
  const { dir, env, git, path, state } = createFixture(t);
  git('worktree', 'add', '-b', 'topic', path);
  state(true);
  const gh = join(dir, 'gh');
  writeFileSync(
    gh,
    readFileSync(gh, 'utf8')
      .replace(
        "echo '{}'; exec sleep 10",
        'echo "Listening for events" >&2; exec sleep 20',
      )
      .replace(
        ' *"/compare/"*)',
        ' *"/pulls/1"*) cat closed;;\n *"/compare/"*)',
      ),
  );
  const child = spawn(process.execPath, [CLI, 'watch', '--dry-run'], {
    cwd: dir,
    env,
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  try {
    for (let i = 0; i < 100 && !output.includes('checkout.would_remove'); i++) {
      await delay(100);
    }
    expect(output).toMatch(/"status":"OPEN"/);
    expect(output).toMatch(/"reason":"merged"/);
    expect(existsSync(path)).toBe(true);
  } finally {
    child.kill();
  }
});

it('should retire a listener and clear a transient error on the next successful event', async (t) => {
  const { dir, env, git, path, state } = createFixture(t);
  git('worktree', 'add', '-b', 'topic', path);
  state(true);
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/sh
cd "$XDG_CONFIG_HOME" || exit 1
case "$*" in
 *"event listen"*)
    while [ ! -f fail ]; do sleep .05; done
    echo '{}'
    while [ ! -f recover ]; do sleep .05; done
    echo '{}'
    exec sleep 20;;
 *"/pulls?"*)
    if [ -f recover ]; then cat closed
    elif [ -f fail ]; then echo "HTTP 503" >&2; exit 1
    else cat state; fi;;
 *) echo main;;
esac
`,
  );
  const child = spawn(process.execPath, [CLI, 'watch', '--dry-run'], {
    cwd: dir,
    env,
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  try {
    for (const [index, trigger] of ['start', 'fail', 'recover'].entries()) {
      writeFileSync(join(dir, trigger), '');
      for (
        let i = 0;
        i < 100 && (output.match(/scan\.finished/g)?.length ?? 0) <= index;
        i++
      ) {
        await delay(100);
      }
      const summary = output
        .split('\n')
        .filter((line) => line.includes('scan.finished'))[index];
      expect(summary, output).toBeTruthy();
      expect(summary).toMatch(index === 1 ? /"errors":1/ : /"errors":0/);
      expect(summary).toMatch(index === 2 ? /"streams":0/ : /"streams":1/);
    }
    expect(output).toMatch(/HTTP 503/);
    expect(output).toMatch(/checkout\.would_remove/);
  } finally {
    child.kill();
  }
});
