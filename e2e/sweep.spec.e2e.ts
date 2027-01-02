import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { setExecutables } from '#adapters/host/process';
import { Journal } from '#application/journal';
import { sweep } from '#application/sweep';

import { CLI, createFixture } from './fixtures/repository';

import type { History } from '#adapters/github/requests';

it('should protect stale workspaces without losing their healthy siblings', (t) => {
  const { dir, root, run, path, clean } = createFixture(t);
  run('jj', 'git', 'init', '--colocate', root);
  run('jj', '-R', root, 'workspace', 'add', path, '-r', '@-');
  const stale = join(dir, 'stale');
  run('jj', '-R', root, 'workspace', 'add', stale, '-r', '@-');
  const executable = run('which', 'jj');
  writeFileSync(
    join(dir, 'jj'),
    `#!/bin/sh
if [ "$PWD" = "${stale}" ] && [ "$2" = log ]; then
  echo "Error: The working copy is stale (not updated since operation abc)." >&2
  exit 1
fi
exec "${executable}" "$@"
`,
    { mode: 0o755 },
  );
  run(process.execPath, CLI, 'init', dir);
  const output = clean('--dry-run');
  expect(output).toMatch(/working copy is stale/i);
  expect(output).toMatch(/checkout.would_remove/);
  expect(output).toMatch(/"repos":1/);
});

it('should keep a broken Git worktree and still assess its sibling', (t) => {
  const { dir, git, path, clean } = createFixture(t);
  git('worktree', 'add', '-b', 'topic', path);
  const broken = join(dir, 'broken');
  git('worktree', 'add', '-b', 'broken', broken);
  writeFileSync(join(broken, '.git'), 'gitdir: /missing/repo.git\n');
  const output = clean('--dry-run');
  expect(output).toMatch(/Cannot verify checkout/);
  expect(output).toMatch(/checkout.would_remove/);
});

it('should protect unavailable comparisons but report repository access failures', (t) => {
  const { dir, git, path, clean } = createFixture(t);
  git('worktree', 'add', '-b', 'topic', path);
  const gh = join(dir, 'gh');
  writeFileSync(
    gh,
    `#!/bin/sh
case "$*" in
 *"/pulls?"*) exit 0;;
 *"/compare/"*) echo "gh: Not Found (HTTP 404)" >&2; exit 1;;
 *) echo main;;
esac
`,
  );
  const output = clean('--dry-run');
  expect(output).toMatch(/GitHub comparison unavailable/);
  expect(output).not.toMatch(/checkout.would_remove/);
  writeFileSync(
    gh,
    '#!/bin/sh\necho "gh: private-detail (HTTP 403)" >&2; exit 1\n',
  );
  expect(() => clean('--dry-run')).toThrow(
    expect.objectContaining({
      stdout: expect.toSatisfy(
        (log: string) =>
          log.includes('Read GitHub PRs for demo/repo failed (HTTP 403)') &&
          !log.includes('private-detail'),
      ),
    }),
  );
});

it('should skip repositories with no origin and avoid assigning another branch PR by commit', (t) => {
  const { git, path, clean, state } = createFixture(t);
  git('worktree', 'add', '-b', 'different', path);
  state(true);
  const output = clean('--dry-run');
  expect(output).toMatch(/"status":"WATCHING"/);
  expect(output).not.toMatch(/"pr":/);
  git('remote', 'remove', 'origin');
  expect(clean('--dry-run')).toMatch(/"repos":0.*"errors":0/);
});

it('should keep a fork with the same head and commit separate from the local worktree', (t) => {
  const { dir, git, path, clean } = createFixture(t);
  git('worktree', 'add', '-b', 'topic', path);
  writeFileSync(
    join(dir, 'state'),
    JSON.stringify({
      head: 'topic',
      base: 'main',
      source: 'fork/repo',
      number: 42,
      sha: git('rev-parse', 'HEAD'),
      open: true,
      merged: false,
    }),
  );
  const output = clean('--dry-run');
  expect(output).toMatch(/"status":"WATCHING"/);
  expect(output).not.toMatch(/"pr":|checkout\.would_remove/);
});

it('should reuse unchanged reads and always revalidate cached removal candidates', async (t) => {
  const { root, dir, path, git, state } = createFixture(t);
  git('worktree', 'add', '-b', 'topic', path);
  const gh = join(dir, 'gh');
  writeFileSync(
    gh,
    `#!/bin/sh
cd "$(dirname "$0")" || exit 1
case "$*" in
 *graphql*) echo '{"r0":["main","tip","date",1,[{"number":1,"updatedAt":"date"}]]}';;
 *"/pulls?"*) echo history >> calls; cat state;;
 *) echo main;;
esac
`,
  );
  setExecutables([gh]);
  const history = new Map<string, History>();
  const journal = new Journal(
    { dryRun: true, service: false },
    () => undefined,
  );
  const scan = async (reuse: boolean): Promise<void> => {
    await sweep({
      roots: [root],
      journal,
      history,
      reuse,
      allowed: () => true,
    });
    journal.finish();
  };
  await scan(false);
  await scan(true);
  expect(journal.view.rows[0]?.status).toBe('PREVIEW');
  expect(readFileSync(join(dir, 'calls'), 'utf8')).toBe('history\n');
  state(true);
  journal.view.dryRun = false;
  await scan(true);
  expect(journal.view.rows[0]?.status).toBe('OPEN');
  expect(existsSync(path)).toBe(true);
  expect(readFileSync(join(dir, 'calls'), 'utf8')).toBe('history\nhistory\n');
});

it('should compare a shared tip only once and refresh on a changed default tip', async (t) => {
  const { dir, git, path, root } = createFixture(t);
  git('worktree', 'add', '-b', 'one', path);
  git('worktree', 'add', '-b', 'two', join(dir, 'second'));
  const gh = join(dir, 'gh');
  writeFileSync(
    gh,
    `#!/bin/sh
cd "$(dirname "$0")" || exit 1
case "$*" in
 *graphql*) cat hint;;
 *"/pulls?"*) echo history >> calls;;
 *"/compare/"*) echo compare >> calls; echo diverged;;
 *) echo main;;
esac
`,
  );
  setExecutables([gh]);
  const journal = new Journal(
    { dryRun: true, service: false },
    () => undefined,
  );
  const history = new Map<string, History>();
  for (const tip of ['a', 'a', 'b']) {
    writeFileSync(
      join(dir, 'hint'),
      JSON.stringify({ r0: ['main', tip, 'date', 0, []] }),
    );
    await sweep({
      roots: [root],
      journal,
      history,
      reuse: true,
      allowed: () => false,
    });
    journal.finish();
    expect(journal.view.rows.length).toBe(2);
  }
  expect(readFileSync(join(dir, 'calls'), 'utf8')).toBe(
    'history\ncompare\nhistory\ncompare\n',
  );
});

it('should keep a queued checkout whose request reopens during a slow removal', (t) => {
  const { dir, git, path, run, clean } = createFixture(t);
  const second = join(dir, 'second');
  git('worktree', 'add', '-b', 'topic', path);
  git('worktree', 'add', '-b', 'second', second);
  const sha = git('rev-parse', 'HEAD');
  const describePulls = (open: boolean): string =>
    ['topic', 'second']
      .map((head, index) =>
        JSON.stringify({
          head,
          base: 'main',
          source: 'demo/repo',
          sha,
          number: index + 1,
          open,
          merged: false,
        }),
      )
      .join('\n');
  writeFileSync(join(dir, 'state'), describePulls(false));
  writeFileSync(join(dir, 'reopened'), describePulls(true));
  const executable = run('which', 'git');
  writeFileSync(
    join(dir, 'git'),
    `#!/bin/sh
case "$*" in
 "worktree remove "*) cp "${dir}/reopened" "${dir}/state"; sleep 11;;
esac
exec "${executable}" "$@"
`,
    { mode: 0o755 },
  );

  const output = clean();
  expect(output.match(/checkout\.removed/g)?.length).toBe(1);
  expect(output).toMatch(/"status":"OPEN"/);
  expect([path, second].filter((entry) => existsSync(entry)).length).toBe(1);
});
