import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { createFixture } from './fixtures/repository';

for (const flag of ['--assume-unchanged', '--skip-worktree']) {
  it('should preserve hidden edits and index flags for ' + flag, (t) => {
    const { git, path, clean } = createFixture(t);
    git('worktree', 'add', '-b', 'topic', path);
    git('-C', path, 'update-index', flag, '.gitignore');
    const index = git('-C', path, 'rev-parse', '--absolute-git-dir');
    const before = readFileSync(join(index, 'index'));
    expect(clean('--dry-run')).toMatch(/checkout\.would_remove/);
    const file = join(path, '.gitignore');
    writeFileSync(file, 'local edit');
    expect(clean('--dry-run')).toMatch(/Hidden Git changes/);
    expect(clean()).toMatch(/Hidden Git changes/);
    expect(readFileSync(file, 'utf8')).toBe('local edit');
    expect(readFileSync(join(index, 'index'))).toStrictEqual(before);
  });
}

it('should name a hidden deletion outside a sparse checkout', (t) => {
  const { git, path, clean } = createFixture(t);
  git('worktree', 'add', '-b', 'topic', path);
  git('-C', path, 'update-index', '--skip-worktree', '.gitignore');
  rmSync(join(path, '.gitignore'));
  expect(clean()).toMatch(/Hidden Git changes/);
  expect(existsSync(path)).toBe(true);
});

it('should allow missing files excluded by sparse checkout', (t) => {
  const { git, root, path, clean, dir } = createFixture(t);
  mkdirSync(join(root, 'excluded'));
  writeFileSync(join(root, 'excluded', 'private'), 'tracked');
  git('add', 'excluded');
  git('commit', '-m', 'add excluded file');
  git('worktree', 'add', '-b', 'topic', path);
  git('-C', path, 'sparse-checkout', 'set', '--cone', 'included');
  expect(existsSync(join(path, 'excluded', 'private'))).toBe(false);
  writeFileSync(
    join(dir, 'state'),
    JSON.stringify({
      number: 1,
      base: 'main',
      source: 'demo/repo',
      head: 'topic',
      sha: git('rev-parse', 'HEAD'),
      merged: true,
      open: false,
    }),
  );
  expect(clean('--dry-run')).toMatch(/checkout\.would_remove/);
});

it('should protect staged edits, additions and deletions in colocated workspaces', (t) => {
  const { run, root, path, clean, git } = createFixture(t);
  run('jj', 'git', 'init', '--colocate', root);
  run('jj', '-R', root, 'workspace', 'add', '--colocate', path, '-r', '@-');
  const file = join(path, '.gitignore');
  writeFileSync(file, 'unique staged edit');
  git('-C', path, 'add', '.gitignore');
  writeFileSync(file, 'cache\n');
  expect(clean('--dry-run')).toMatch(/Staged Git changes/);
  expect(clean()).toMatch(/Staged Git changes/);
  expect(git('-C', path, 'show', ':.gitignore')).toBe('unique staged edit');
  git('-C', path, 'reset', 'HEAD', '--', '.gitignore');
  git('-C', path, 'rm', '--cached', '.gitignore');
  expect(clean()).toMatch(/Staged Git changes/);
  git('-C', path, 'reset', 'HEAD', '--', '.gitignore');
  writeFileSync(join(path, 'new'), 'added');
  git('-C', path, 'add', 'new');
  expect(clean()).toMatch(/Staged Git changes/);
  expect(git('-C', path, 'show', ':new')).toBe('added');
});

it('should recheck hidden edits introduced during GitHub verification', (t) => {
  const { dir, git, path, clean } = createFixture(t);
  git('worktree', 'add', '-b', 'topic', path);
  git('-C', path, 'update-index', '--assume-unchanged', '.gitignore');
  const gh = join(dir, 'gh');
  writeFileSync(
    gh,
    readFileSync(gh, 'utf8').replace(
      'cat state',
      'echo changed > "$XDG_CONFIG_HOME/topic/.gitignore"; cat state',
    ),
  );
  expect(clean()).toMatch(/Local state changed/);
  expect(readFileSync(join(path, '.gitignore'), 'utf8')).toBe('changed\n');
});

it('should keep unresolved index entries even without a merge marker', (t) => {
  const { root, path, git, run, clean } = createFixture(t);
  run('jj', 'git', 'init', '--colocate', root);
  run('jj', '-R', root, 'workspace', 'add', '--colocate', path, '-r', '@-');
  const original = git('rev-parse', 'HEAD:.gitignore');
  const other = git('hash-object', '-w', '--stdin');
  git('-C', path, 'update-index', '--force-remove', '.gitignore');
  run(
    'sh',
    '-c',
    `printf '100644 %s 2\\t.gitignore\\n100644 %s 3\\t.gitignore\\n' "$1" "$2" | git -C "$3" update-index --index-info`,
    'sh',
    original,
    other,
    path,
  );
  expect(clean()).toMatch(/Staged Git changes/);
  expect(git('-C', path, 'ls-files', '-u')).toMatch(/3\s+\.gitignore/);
});
