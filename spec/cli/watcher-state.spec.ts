import { describe, expect, it } from 'vitest';

import { describeState } from '#cli/watcher-state';

import type { View } from '#domain/events';

const view: View = {
  rows: [],
  activity: [],
  repos: 0,
  streams: 0,
  errors: 0,
  paused: false,
  dryRun: true,
  service: false,
};
const scanned = '2026-12-24T12:00:00.000Z';

describe('fn:describeState', () => {
  it('should report the most significant condition first', () => {
    const busy = { ...view, scanned, errors: 1, scanning: 'app' };

    expect(
      [
        { ...busy, paused: true, stale: true },
        { ...busy, paused: true },
        busy,
        { ...view, scanned, errors: 1 },
        { ...view, scanned },
        view,
      ].map(describeState),
    ).toStrictEqual([
      'STALE',
      'PAUSED',
      'SCANNING',
      'DEGRADED',
      'WATCHING',
      'SCANNING',
    ]);
  });
});
