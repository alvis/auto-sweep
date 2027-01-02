import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { Journal } from '#application/journal';
import { sweep } from '#application/sweep';

import { createFinishedCheckout } from '../fixtures/finished';

import type { Row, WatchEvent } from '#domain/events';

const scan = async (dir: string, dryRun: boolean): Promise<WatchEvent[]> => {
  const events: WatchEvent[] = [];
  const journal = new Journal({ dryRun, service: false }, (event) => {
    events.push(event);
  });
  await sweep({ roots: [dir], journal, allowed: () => true });
  journal.finish();

  return events;
};

describe('fn:sweep', () => {
  it('should preview a checkout whose pull request merged on GitHub, then remove it', async (context) => {
    const { dir, path, repo } = createFinishedCheckout(context);
    const row: Partial<Row> = { path, repo, pr: 1, reason: 'merged' };

    expect(await scan(dir, true)).toMatchObject([
      { event: 'checkout.would_remove', ...row },
      { event: 'scan.finished', repos: 1, remaining: 1, errors: 0 },
    ]);
    expect(existsSync(path)).toBe(true);

    expect(await scan(dir, false)).toMatchObject([
      { event: 'checkout.removed', ...row },
      { event: 'scan.finished', repos: 1, remaining: 0, removed: 1, errors: 0 },
    ]);
    expect(existsSync(path)).toBe(false);
  });

  it('should keep a checkout with work that GitHub never saw', async (context) => {
    const { dir, path, git } = createFinishedCheckout(context);
    const draft = join(dir, 'draft');
    git('worktree', 'add', '-b', 'draft', draft, 'main');
    writeFileSync(join(path, 'notes'), 'unsaved');

    const events = await scan(dir, false);

    expect(events).toContainEqual(
      expect.objectContaining({
        path,
        status: 'PROTECTED',
        reason: 'Local changes or nonempty working copy',
      }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        path: draft,
        status: 'PROTECTED',
        reason: expect.stringContaining('comparison unavailable'),
      }),
    );
    expect([path, draft].every((folder) => existsSync(folder))).toBe(true);
  });
});
