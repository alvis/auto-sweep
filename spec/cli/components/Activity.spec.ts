import { setTimeout as delay } from 'node:timers/promises';

import { render } from 'ink-testing-library';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { Activity } from '#cli/components/Activity';

import type { Payload, WatchEvent } from '#domain/events';

const tick = 40;
const ESCAPE = '\u{1B}';

const payloads: Payload[] = [
  { event: 'error', reason: 'Read failed' },
  {
    event: 'scan.finished',
    repos: 1,
    remaining: 0,
    removed: 2,
    errors: 1,
    streams: 0,
  },
  {
    event: 'scan.finished',
    repos: 1,
    remaining: 0,
    removed: 0,
    errors: 2,
    streams: 0,
  },
  { event: 'checkout.gone', path: '/gone' },
  {
    event: 'checkout.kept',
    name: 'topic',
    repo: 'demo/app',
    kind: 'Git',
    path: '/topic',
    status: 'OPEN',
    reason: 'Pull request open',
  },
  { event: 'watch.paused' },
];
const events: WatchEvent[] = payloads.map((payload, index) => ({
  ...payload,
  v: 1,
  sequence: payloads.length - index,
  at: `2026-12-24T12:00:0${index}.0Z`,
}));

describe('rc:Activity', () => {
  it('should summarize every kind of event', async () => {
    const screen = render(createElement(Activity, { events, lines: 10 }));
    await delay(tick);
    const frame = screen.lastFrame() ?? '';
    screen.unmount();

    expect(frame.split('\n')).toEqual(
      [
        /12:00:00 .*Read failed/,
        /Scan .*2 removed .*1 error(?!s)/,
        /Scan .*0 removed .*2 errors/,
        /Gone .*\/gone/,
        /OPEN topic .*Pull request open/,
        /12:00:05 .*paused/,
      ].map((pattern) => expect.stringMatching(pattern)),
    );
  });

  it('should keep a folder name from adding an entry', () => {
    const gone: WatchEvent = {
      event: 'checkout.gone',
      path: '/a\n12:00:00 Removed /b',
      v: 1,
      sequence: 1,
      at: '2026-12-24T12:00:00.000Z',
    };
    const screen = render(
      createElement(Activity, { events: [gone], lines: 5 }),
    );
    const frame = screen.lastFrame() ?? '';
    screen.unmount();

    expect(frame.split('\n')).toHaveLength(1);
    expect(frame).toMatch(/Gone .*\/a/);
  });

  it('should move, wrap, expand and return with the keyboard', async (context) => {
    const screen = render(createElement(Activity, { events, lines: 1 }));
    context.onTestFinished(() => screen.unmount());
    await delay(tick);
    const press = async (key: string): Promise<string> => {
      screen.stdin.write(key);
      await delay(tick);

      return screen.lastFrame() ?? '';
    };
    const frames: string[] = [];

    for (const key of [
      'k',
      'j',
      'j',
      `${ESCAPE}[A`,
      `${ESCAPE}[B`,
      '\r',
      ESCAPE,
      '\r',
      '\r',
    ]) {
      frames.push(await press(key));
    }

    expect(frames).toEqual(
      [
        /paused/,
        /Read failed/,
        /1 error/,
        /Read failed/,
        /1 error/,
        /1 error\s*\nEsc back/,
        /^12:00:01/,
        /Esc back/,
        /^12:00:01/,
      ].map((pattern) => expect.stringMatching(pattern)),
    );
  });

  it('should ignore keys without any activity', async (context) => {
    const screen = render(createElement(Activity, { events: [], lines: 1 }));
    context.onTestFinished(() => screen.unmount());
    await delay(tick);

    screen.stdin.write('\r');
    await delay(tick);

    expect(screen.lastFrame()).toBe('No activity yet.');
  });
});
