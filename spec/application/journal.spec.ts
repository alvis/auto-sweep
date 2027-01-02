import { expect, it } from 'vitest';

import { Journal } from '#application/journal';

import type { WatchEvent, Row } from '#domain/events';

it('should emit changes once and retain unseen rows across incomplete scans', () => {
  const events: WatchEvent[] = [];
  const journal = new Journal({ dryRun: true, service: false }, (event) => {
    events.push(event);
  });
  const row: Row = {
    repo: 'demo/repo',
    kind: 'Git',
    name: 'base',
    path: '/demo',
    reason: 'locked',
    status: 'LOCKED',
  };
  for (const errors of [0, 0, 1, 0]) {
    journal.begin();
    if (!errors) {
      journal.activityByPath.set(row.path, events.length + 1);
    }
    if (events.length === 0 || events.length === 2) {
      journal.observe(row);
    }
    journal.view.errors = errors;
    journal.finish();
    if (errors) {
      expect(journal.view.rows[0]?.stale).toBe(true);
    }
    if (events.length === 3) {
      expect(journal.view.rows[0]?.updatedAt).toBe(3);
    }
  }
  expect(events.every((event) => !('updatedAt' in event))).toBe(true);
  expect(events.map((e) => e.event)).toStrictEqual([
    'checkout.kept',
    'scan.finished',
    'scan.finished',
    'scan.finished',
    'checkout.gone',
    'scan.finished',
  ]);
});

it('should show partial inventory and retain early errors throughout a large scan', () => {
  const journal = new Journal(
    { dryRun: true, service: false },
    () => undefined,
  );
  journal.begin();
  journal.emit({
    event: 'error',
    reason: 'List local checkouts failed',
    path: '/demo',
  });
  for (let i = 0; i < 150; i++) {
    journal.observe({
      repo: 'demo/test',
      path: '/test/' + i,
      name: 'topic-' + i,
      kind: 'Git',
      status: 'OPEN',
      reason: 'Open',
    });
  }
  journal.progress('next');
  expect(journal.view.rows.length).toBe(150);
  expect(journal.view.scanning).toBe('next');
  expect(journal.view.scanned).toBeUndefined();
  journal.finish();
  expect(journal.view.scanning).toBeUndefined();
  expect(journal.view.activity.some((item) => item.event === 'error')).toBe(
    true,
  );
  journal.begin();
  expect(journal.view.activity.some((item) => item.event === 'error')).toBe(
    false,
  );
});

it('should preserve unrelated rows and defer disappearance until full discovery', () => {
  const journal = new Journal(
    { dryRun: true, service: false },
    () => undefined,
  );
  const row: Row = {
    name: 'topic',
    path: '/first',
    repo: 'owner/one',
    kind: 'Git',
    status: 'OPEN',
    reason: 'open',
  };
  journal.begin();
  journal.view.repos = 2;
  journal.observe(row);
  journal.observe({ ...row, repo: 'owner/two', path: '/second' });
  journal.finish();
  journal.begin(new Set([row.repo]));
  journal.finish();
  expect(journal.view.repos).toBe(2);
  expect(journal.view.rows.map((item) => item.stale)).toStrictEqual([
    true,
    false,
  ]);
  expect(
    journal.view.activity.some((event) => event.event === 'checkout.gone'),
  ).toBe(false);
  journal.begin();
  journal.finish();
  expect(journal.view.rows.length).toBe(0);
});

it('should clear recovered errors without hiding unrelated failures', () => {
  const journal = new Journal(
    { dryRun: true, service: false },
    () => undefined,
  );
  journal.begin();
  journal.fail('/one');
  journal.fail('/one');
  journal.fail('demo/one');
  journal.fail('/two');
  journal.finish();
  journal.begin(new Set(['demo/one']), ['/one']);
  journal.finish();
  expect(journal.view.errors).toBe(1);
  expect(journal.failed('/two')).toBe(true);
  journal.begin(new Set(['demo/two']), ['/two']);
  journal.finish();
  expect(journal.view.errors).toBe(0);
});

it('should keep the last complete inventory on screen while a later scan runs', () => {
  const journal = new Journal(
    { dryRun: true, service: false },
    () => undefined,
  );
  journal.begin();
  journal.observe({
    repo: 'demo/repo',
    kind: 'Git',
    name: 'topic',
    path: '/demo',
    reason: 'open',
    status: 'OPEN',
  });
  journal.finish();
  const settled = journal.view.rows;

  journal.begin();
  journal.progress('repo');

  expect(journal.view.rows).toBe(settled);
});

it('should report a finished checkout as removable while previewing', () => {
  const events: WatchEvent[] = [];
  const journal = new Journal({ dryRun: true, service: false }, (event) => {
    events.push(event);
  });
  const row: Row = {
    repo: 'demo/repo',
    kind: 'Git',
    name: 'topic',
    path: '/demo',
    reason: 'merged',
    status: 'PREVIEW',
  };
  journal.begin();
  journal.observe(row);

  expect(events).toStrictEqual([
    expect.objectContaining({ event: 'checkout.would_remove', path: '/demo' }),
  ]);
});
