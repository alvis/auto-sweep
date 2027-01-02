import { setTimeout as delay } from 'node:timers/promises';

import { render as renderFrames } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';

import { Journal } from '#application/journal';
import { openScreen } from '#cli/screen';

import type * as Ink from 'ink';

const { render, frames, closed } = vi.hoisted(() => ({
  render: vi.fn<typeof Ink.render>(),
  frames: [] as Array<() => string>,
  closed: vi.fn<() => void>(),
}));

vi.mock('ink', async (importOriginal) => ({
  ...(await importOriginal<typeof Ink>()),
  render,
}));

const tick = 40;

describe('fn:openScreen', () => {
  it('should repaint new state, leave Ctrl+C to the dashboard and unmount on close', async () => {
    render.mockImplementation((element) => {
      const screen = renderFrames(
        element as Parameters<typeof renderFrames>[0],
      );
      frames.push(() => screen.lastFrame() ?? '');

      return {
        rerender: screen.rerender,
        unmount: () => {
          screen.unmount();
          closed();
        },
      } satisfies Partial<Ink.Instance> as Partial<Ink.Instance> as Ink.Instance;
    });
    const { view } = new Journal(
      { dryRun: true, service: false },
      () => undefined,
    );
    const screen = openScreen({
      view,
      attached: false,
      onQuit: () => undefined,
      onPause: () => undefined,
      onScan: () => undefined,
    });
    await delay(tick);
    view.paused = true;

    screen.update(view);
    await delay(tick);
    const frame = frames[0]!();
    screen.close();

    expect(frame).toMatch(/PAUSED/);
    expect(render.mock.calls.map(([, options]) => options)).toEqual([
      { exitOnCtrlC: false },
    ]);
    expect(closed).toHaveBeenCalledOnce();
  });
});
