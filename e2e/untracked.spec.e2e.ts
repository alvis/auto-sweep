import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { createFixture } from './fixtures/repository';

it('should protect oversized files even when jj reports an empty commit', (t) => {
  const { root, path, run, clean } = createFixture(t);
  run('jj', 'git', 'init', '--colocate', root);
  run('jj', '-R', root, 'workspace', 'add', '--colocate', path, '-r', '@-');
  const file = join(path, 'large');
  const data = Buffer.alloc(2_097_152);
  writeFileSync(file, data);
  expect(clean('--dry-run')).toMatch(/Untracked files/);
  expect(clean()).toMatch(/Untracked files/);
  expect(readFileSync(file)).toStrictEqual(data);
});

it('should recheck non-colocated workspaces after GitHub verification and still remove ignored files', (t) => {
  const { dir, root, path, run, clean } = createFixture(t);
  run('jj', 'git', 'init', '--colocate', root);
  run('jj', '-R', root, 'workspace', 'add', '--no-colocate', path, '-r', '@-');
  run(
    'jj',
    '-R',
    path,
    'config',
    'set',
    '--repo',
    'snapshot.auto-track',
    'none()',
  );
  expect(existsSync(join(path, '.git'))).toBe(false);
  writeFileSync(join(path, 'cache'), 'ignored');
  expect(clean('--dry-run')).toMatch(/checkout\.would_remove/);
  const gh = join(dir, 'gh');
  const original = readFileSync(gh, 'utf8');
  writeFileSync(
    gh,
    original.replace(
      'cat state',
      'echo local > "$XDG_CONFIG_HOME/topic/notes"; cat state',
    ),
  );
  expect(clean()).toMatch(/Local state changed/);
  expect(readFileSync(join(path, 'notes'), 'utf8')).toBe('local\n');
  writeFileSync(gh, original);
  expect(clean('--dry-run')).toMatch(/Untracked files/);
  rmSync(join(path, 'notes'));
  expect(clean()).toMatch(/checkout\.removed/);
  expect(existsSync(path)).toBe(false);
});

it('should protect a workspace when file enumeration warns about an unreadable directory', (t) => {
  const { dir, root, path, run, clean } = createFixture(t);
  run('jj', 'git', 'init', '--colocate', root);
  run('jj', '-R', root, 'workspace', 'add', path, '-r', '@-');
  const git = run('which', 'git');
  writeFileSync(
    join(dir, 'git'),
    `#!/bin/sh
case "$*" in
  *"ls-files"*) echo "warning: could not open directory" >&2; exit 0;;
esac
exec "${git}" "$@"
`,
    { mode: 0o755 },
  );
  expect(clean()).toMatch(/Cannot verify checkout/);
  expect(existsSync(path)).toBe(true);
});
