import { setTimeout as delay } from 'node:timers/promises';

import { render } from 'ink-testing-library';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { Journal } from '#application/journal';
import { Dashboard } from '#cli/components/Dashboard';

import type { TestContext } from 'vitest';

import type { Row, View } from '#domain/events';

const first: Row = {
  name: 'parent',
  repo: 'demo/repo',
  kind: 'Git',
  path: '/demo/parent',
  status: 'WAITING',
  reason: 'Related request #42 is open',
  pr: 41,
};
const second: Row = {
  ...first,
  path: '/demo/child',
  name: 'child',
  kind: 'jj',
  status: 'OPEN',
  reason: 'Pull request open',
  pr: 42,
};
const tick = 40;
const ESCAPE = '\u{1B}';

/**
 * opens the dashboard over an inventory
 * @param context active test
 * @param rows known checkouts
 * @param service state of the service to attach to, or nothing for an owned session
 * @returns screen, its properties, requested actions and a keyboard
 */
async function open(
  context: TestContext,
  rows: Row[],
  service?: Partial<View>,
) {
  const { view } = new Journal(
    { dryRun: true, service: false },
    () => undefined,
  );
  const actions: string[] = [];
  const record = (action: string) => (): void => {
    actions.push(action);
  };
  const props = {
    view: { ...view, ...service, rows },
    attached: service !== undefined,
    onQuit: record('quit'),
    onPause: record('pause'),
    onScan: record('scan'),
  };
  const screen = render(createElement(Dashboard, props));
  context.onTestFinished(() => screen.unmount());
  await delay(tick);
  const press = async (...keys: string[]): Promise<string> => {
    for (const key of keys) {
      screen.stdin.write(key);
      await delay(tick);
    }

    return screen.lastFrame() ?? '';
  };

  return { screen, props, actions, press };
}

describe('Dashboard', () => {
  it('should pluralize each dashboard count independently', async (context) => {
    const { view } = new Journal(
      { dryRun: true, service: false },
      () => undefined,
    );
    const frame = (
      repos: number,
      streams: number,
      rows: Row[],
    ): ReturnType<typeof createElement> =>
      createElement(Dashboard, {
        view: { ...view, repos, streams, rows },
        attached: false,
        onQuit: () => undefined,
        onPause: () => undefined,
        onScan: () => undefined,
      });
    const screen = render(frame(0, 0, []));
    context.onTestFinished(() => screen.unmount());
    await delay(tick);
    expect(screen.lastFrame() ?? '').toMatch(
      /0 repos · 0 checkouts · 0 streams/,
    );
    screen.rerender(frame(1, 1, [first, second]));
    await delay(tick);
    expect(screen.lastFrame() ?? '').toMatch(/1 repo · 2 checkouts · 1 stream/);
    screen.rerender(frame(2, 2, [first]));
    await delay(tick);
    expect(screen.lastFrame() ?? '').toMatch(
      /2 repos · 1 checkout · 2 streams/,
    );
  });

  it('should say that it is scanning before any checkout is known', async (context) => {
    const { screen } = await open(context, []);

    expect(screen.lastFrame() ?? '').toMatch(/Scanning repositories/);
  });

  it('should say that nothing was found once a scan has finished', async (context) => {
    const { screen, props } = await open(context, []);

    screen.rerender(
      createElement(Dashboard, {
        ...props,
        view: { ...props.view, scanned: '2026-12-24T12:00:00.000Z' },
      }),
    );
    await delay(tick);

    const frame = screen.lastFrame() ?? '';
    expect(frame).toMatch(/No secondary checkouts found/);
    expect(frame).not.toMatch(/Scanning repositories/);
  });

  it('should list each checkout once under its repository with its decision', async (context) => {
    const { screen } = await open(context, [
      first,
      { ...second, name: 'feature/token-tests' },
    ]);

    const frame = screen.lastFrame() ?? '';
    expect(frame).toMatch(/Related request #42/);
    expect(frame).toMatch(/Checkouts \[1\]\s+Activity \[2\]\s+Service \[3\]/);
    expect(frame).toMatch(/By repo \[g\]/);
    expect(frame.split('─ demo/repo ─').length).toBe(2);
    expect(frame).toMatch(/CHECKOUT\s+TYPE\s+PR\s+DECISION/);
    expect(frame).toMatch(/feature\/token-tests\s+jj\s+#42\s+◷ PR open/);
  });

  it('should filter and group checkouts by decision', async (context) => {
    const { press } = await open(context, [first, second]);

    expect(await press('f')).toMatch(/2 of 2 · Waiting/);
    expect(await press('f', 'g')).toMatch(/─ Waiting ─/);
  });

  it('should treat shortcut letters as text while searching', async (context) => {
    const { press, actions } = await open(context, [first, second]);

    expect(await press('/', 'q')).toMatch(/No matching/);
    expect(await press(ESCAPE, '/', '#42', '\r')).toMatch(/1 of 2/);
    expect(actions).toStrictEqual([]);
  });

  it('should open help over the list', async (context) => {
    const { press } = await open(context, [first, second]);

    expect(await press('?')).toMatch(/Esc back/);
  });

  it('should keep the inspected checkout selected when the list is reordered', async (context) => {
    const { screen, press, props } = await open(context, [first, second]);

    expect(await press('j', '\r')).toMatch(/\/demo\/child/);
    screen.rerender(
      createElement(Dashboard, {
        ...props,
        view: {
          ...props.view,
          rows: [first, { ...second, updatedAt: Date.now() }],
        },
      }),
    );
    await delay(tick);

    expect(screen.lastFrame() ?? '').toMatch(/\/demo\/child/);
  });

  it('should let the owning terminal pause, scan and quit', async (context) => {
    const { press, actions } = await open(context, [first]);

    await press('p', 'r', 'q');

    expect(actions).toStrictEqual(['pause', 'scan', 'quit']);
  });

  it('should only let an attached terminal detach from the service', async (context) => {
    const { press, actions } = await open(context, [first], {
      service: true,
      stale: true,
    });

    const frame = await press('3', 'p', 'r', 'q');

    expect(frame).toMatch(/VIEW ONLY/);
    expect(frame).toMatch(/STALE/);
    expect(frame).toMatch(/Read-only/);
    expect(actions).toStrictEqual(['quit']);
  });
});

it('should reach an older error and reveal its full path in Activity', async (context) => {
  const journal = new Journal(
    { dryRun: true, service: false },
    () => undefined,
  );
  journal.emit({
    event: 'error',
    reason: 'Read directory failed',
    path: '/long/' + 'folder/'.repeat(20) + 'last-folder',
  });
  for (let i = 0; i < 30; i++) {
    journal.emit({ event: 'watch.paused' });
  }
  const screen = render(
    createElement(Dashboard, {
      view: journal.view,
      attached: false,
      onQuit: () => undefined,
      onPause: () => undefined,
      onScan: () => undefined,
    }),
  );
  context.onTestFinished(() => screen.unmount());
  await delay(tick);
  for (const key of ['2', 'k', '\r']) {
    screen.stdin.write(key);
    await delay(tick);
  }
  expect(screen.lastFrame() ?? '').toMatch(/last-folder/);
});

it('should keep counts, keyboard shortcuts and long checkout columns readable on resize', async (context) => {
  const { view } = new Journal(
    { dryRun: true, service: false },
    () => undefined,
  );
  const screen = render(
    createElement(Dashboard, {
      view: {
        ...view,
        scanning: 'a-very-long-repository-name'.repeat(3),
        repos: 25,
        streams: 2,
        rows: [{ ...first, name: 'feature/' + 'long-name-'.repeat(10) }],
      },
      attached: false,
      onQuit: () => undefined,
      onPause: () => undefined,
      onScan: () => undefined,
    }),
  );
  context.onTestFinished(() => screen.unmount());
  await delay(tick);
  for (const columns of [58, 80, 100]) {
    Object.defineProperties(screen.stdout, {
      columns: { value: columns, configurable: true },
      rows: { value: 24, configurable: true },
    });
    screen.stdout.emit('resize');
    await delay(tick);
    const frame = screen.lastFrame() ?? '';
    expect(frame).toMatch(/25 repos · 1 checkout · 2 streams/);
    expect(frame).toMatch(/… +(?:Git +)?#41/);
    expect(frame).toMatch(/↑↓ Move.*q Quit/);
    expect(frame.split('\n').length <= 24).toBe(true);
  }
});

it.for([true, false])(
  'should keep cleanup mode visible at every terminal size with dry run %s',
  async (dryRun, context) => {
    const { view } = new Journal(
      { dryRun: true, service: false },
      () => undefined,
    );
    const screen = render(
      createElement(Dashboard, {
        view: { ...view, dryRun, rows: [first, second], errors: 1 },
        attached: false,
        onQuit: () => undefined,
        onPause: () => undefined,
        onScan: () => undefined,
      }),
    );
    context.onTestFinished(() => screen.unmount());
    await delay(tick);
    for (const [columns, rows] of [
      [80, 14],
      [46, 24],
      [46, 12],
      [80, 12],
      [32, 8],
      [58, 18],
      [100, 26],
    ] as const) {
      Object.defineProperties(screen.stdout, {
        columns: { value: columns, configurable: true },
        rows: { value: rows, configurable: true },
      });
      screen.stdout.emit('resize');
      await delay(tick);
      const output = screen.lastFrame() ?? '';
      expect(output.split('\n', 1)[0]!).toMatch(
        dryRun ? /DRY RUN/ : /AUTO REMOVE/,
      );
      expect(output.split('\n').length <= rows, output).toBe(true);
      if (columns < 42) {
        expect(output).toMatch(/Resize/);
      } else {
        expect(output).toMatch(/parent/);
        expect(output).toMatch(/q Quit/);
        expect(output).not.toMatch(/1 errors/);
      }
    }
  },
);
