import { homedir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { describe, expect, it } from 'vitest';

import { Journal } from '#application/journal';
import { createReport } from '#cli/report';

import type { Row } from '#domain/events';

const ESCAPE = '\u{1B}';

const row = (name: string, fields: Partial<Row> = {}): Row => ({
  path: join(homedir(), name),
  repo: 'demo/app',
  kind: 'Git',
  name,
  status: 'PREVIEW',
  reason: 'merged',
  ...fields,
});

/**
 * captures the report of one scan
 * @param dryRun preview mode
 * @returns journal feeding the report and its plain output lines
 */
function capture(dryRun: boolean): { journal: Journal; lines: string[] } {
  const lines: string[] = [];
  const push = (line: string): void => {
    lines.push(stripVTControlCharacters(line));
  };
  const journal = new Journal(
    { dryRun, service: false },
    createReport({ info: push, problem: push }),
  );
  journal.emit({ event: 'watch.started', dryRun, service: false });
  journal.begin();

  return { journal, lines };
}

describe('fn:createReport', () => {
  it('should group a preview by repository and explain the next step', () => {
    const { journal, lines } = capture(true);
    journal.view.repos = 2;
    journal.observe(
      row('web', { repo: 'demo/web', reason: 'closed stack', pr: 7 }),
    );
    journal.observe(row('b', { reason: 'in default branch' }));
    journal.observe(row('a', { pr: 12 }));
    journal.observe(
      row('open', { status: 'OPEN', reason: 'Pull request open' }),
    );
    journal.finish();
    journal.emit({ event: 'watch.stopped' });

    expect(lines).toStrictEqual([
      'Scanning repositories. This is a preview, so nothing will be deleted.',
      '',
      'demo/app (2)',
      `  PR #12 merged      ${join('~', 'a')}`,
      `  In default branch  ${join('~', 'b')}`,
      '',
      'demo/web (1)',
      `  PR #7 closed       ${join('~', 'web')}`,
      '',
      '3 checkouts ready to remove, 1 kept. Scanned 2 repositories in 0s.',
      'To delete them permanently, including ignored files, run "auto-sweep clean".',
    ]);
  });

  it('should report removals and problems as they happen', () => {
    const { journal, lines } = capture(false);
    journal.view.repos = 1;
    journal.observe(row('a', { status: 'REMOVED', pr: 12 }));
    journal.fail('/repo');
    journal.emit({
      event: 'error',
      path: '/repo',
      reason: 'Read origin failed',
    });

    expect(lines.slice(2)).toStrictEqual([
      `✓ Removed  PR #12 merged      ${join('~', 'a')}`,
      '✗ Read origin failed  /repo',
    ]);
    journal.finish();
    expect(lines.slice(4)).toStrictEqual([
      '',
      '1 checkout removed, 0 kept. Scanned 1 repository in 0s.',
      '1 problem found. Affected checkouts were kept.',
    ]);
  });

  it('should say when a scan stops before finishing', () => {
    const { journal, lines } = capture(false);
    journal.observe(row('a', { status: 'REMOVED' }));
    journal.emit({ event: 'watch.stopped' });

    expect(lines.at(-1)).toBe('Scan stopped early. 1 checkout removed.');
  });

  it('should state plainly that no checkout qualifies', () => {
    for (const dryRun of [true, false]) {
      const { journal, lines } = capture(dryRun);
      journal.observe(row('a', { status: 'OPEN' }));
      journal.finish();

      expect(lines.slice(2)).toStrictEqual([
        `${dryRun ? 'Nothing to remove' : 'Nothing removed'}, 1 kept. Scanned 0 repositories in 0s.`,
      ]);
    }
  });

  it('should not let a folder name rewrite the list of checkouts', () => {
    const lines: string[] = [];
    const push = (line: string): void => {
      lines.push(line);
    };
    const journal = new Journal(
      { dryRun: true, service: false },
      createReport({ info: push, problem: push }),
    );
    // moves up one line and erases it
    const path = `/code/a${ESCAPE}[1A${ESCAPE}[2K\rb`;
    journal.begin();
    journal.observe(row('a', { path }));
    journal.emit({ event: 'error', path, reason: 'Read failed' });
    journal.finish();

    const printed = lines.filter((line) => line.includes('/code/a'));
    expect(printed).toHaveLength(2);
    for (const line of printed) {
      expect(line).toMatch(/\/code\/a b$/);
    }
  });

  it('should describe the reason without inventing a number or abbreviating other folders', () => {
    const { journal, lines } = capture(false);
    const path = join(`${homedir()}-sibling`, 'a');
    journal.observe(row('a', { status: 'REMOVED', path }));
    journal.emit({ event: 'error', reason: 'Read failed' });

    expect(lines.slice(2)).toStrictEqual([
      `✓ Removed  PR merged          ${path}`,
      '✗ Read failed',
    ]);
  });
});
