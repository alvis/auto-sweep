import { existsSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import { Journal } from '#application/journal';
import { runSession } from '#application/watch';

import { createFinishedCheckout } from '../fixtures/finished';

import type { WatchControls } from '#application/watch';
import type { WatchEvent } from '#domain/events';

describe('fn:runSession', () => {
  it('should keep a finished checkout while paused and remove it once resumed', async (context) => {
    const { dir, path } = createFinishedCheckout(context);
    const events: WatchEvent[] = [];
    const journal = new Journal({ dryRun: false, service: false }, (event) => {
      events.push(event);
    });
    const opened = Promise.withResolvers<WatchControls>();
    const session = runSession({
      roots: [dir],
      journal,
      once: false,
      open: (controls) => {
        controls.onPause();
        opened.resolve(controls);

        return { update: () => undefined, close: () => undefined };
      },
    });
    const { onPause, onQuit } = await opened.promise;
    const waitFor = async (expected: object): Promise<void> =>
      vi.waitFor(
        () => expect(events).toContainEqual(expect.objectContaining(expected)),
        { timeout: 30_000, interval: 50 },
      );

    await waitFor({ path, reason: 'Cleanup suspended' });
    await waitFor({ event: 'scan.finished' });
    expect(existsSync(path)).toBe(true);

    onPause();
    await waitFor({ event: 'checkout.removed', path });
    expect(existsSync(path)).toBe(false);

    onQuit();
    await session;
    expect(events.at(-1)?.event).toBe('watch.stopped');
  });
});
