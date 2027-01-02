import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { expect, it } from 'vitest';

import { CLI, createFixture, WORKER } from './fixtures/repository';

it('should register a preview job, run its worker and refuse concurrent cleanup', async (context) => {
  expect(
    ['darwin', 'linux'].includes(process.platform),
    'Fixture requires a POSIX shell and isolated user manager',
  ).toBe(true);
  const { dir, env, git, path, run } = createFixture(context);
  git('worktree', 'add', '-b', 'topic', path);
  const settings = join(dir, 'auto-sweep', 'service.json');
  const service = (...args: string[]): string =>
    run(process.execPath, CLI, 'service', ...args);
  for (const tool of ['launchctl', 'systemctl']) {
    writeFileSync(
      join(dir, tool),
      '#!/bin/sh\necho "$@" >> "$HOME/actions"\n',
      { mode: 0o755 },
    );
  }
  env.GH_TOKEN = 'fixture-credential';
  service('install', '--dry-run');
  if (process.platform === 'darwin') {
    execFileSync('/usr/bin/plutil', [
      '-lint',
      join(dir, 'Library', 'LaunchAgents', 'com.github.alvis.auto-sweep.plist'),
    ]);
  }
  expect(readFileSync(settings, 'utf8')).not.toMatch(/fixture-credential/);
  expect(readFileSync(join(dir, 'actions'), 'utf8')).toMatch(
    /bootstrap|enable --now/,
  );
  const child = spawn(process.execPath, [WORKER, settings], {
    cwd: dir,
    env,
  });
  try {
    const lines = createInterface({ input: child.stdout });
    const events: string[] = [];
    for await (const line of lines) {
      const record = JSON.parse(line);
      events.push(record.event);
      if (record.event === 'scan.finished') {
        break;
      }
    }
    expect(events).toStrictEqual([
      'watch.started',
      'checkout.would_remove',
      'scan.finished',
    ]);
    expect(existsSync(path)).toBe(true);
    expect(service('status')).toMatch(/Running.*dry run/);
    expect(service('logs')).toMatch(/checkout.would_remove/);
    expect(() => run(process.execPath, CLI, 'clean')).toThrow(
      expect.objectContaining({
        stdout: expect.stringContaining('already running'),
      }),
    );
    expect(existsSync(path)).toBe(true);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'close');
      child.kill();
      await exit;
    }
  }
  expect(service('status')).toMatch(/Stopped or stale/);
  service('stop');
  service('start');
  service('restart');
  service('uninstall');
  expect(existsSync(settings)).toBe(false);
  expect(existsSync(join(dir, 'auto-sweep', 'roots.json'))).toBe(true);
});
