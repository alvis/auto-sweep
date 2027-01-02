import { render } from 'ink-testing-library';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { CheckoutDetails } from '#cli/components/CheckoutDetails';

import type { DisplayRow } from '#domain/events';

const row: DisplayRow = {
  name: 'topic',
  repo: 'demo/app',
  kind: 'Git',
  path: '/topic',
  status: 'OPEN',
  reason: 'Pull request open',
};

describe('rc:CheckoutDetails', () => {
  it('should show the full evidence and say when it is unknown or stale', () => {
    const screen = render(
      createElement(CheckoutDetails, {
        row: { ...row, stale: true },
        expanded: true,
      }),
    );
    const unknown = screen.lastFrame() ?? '';
    screen.rerender(
      createElement(CheckoutDetails, {
        row: {
          ...row,
          pr: 4,
          tip: '1'.repeat(8) + '2'.repeat(8),
          updatedAt: Date.parse('2026-12-24T12:00:00Z'),
        },
        expanded: true,
      }),
    );
    const known = screen.lastFrame() ?? '';
    screen.unmount();

    expect(unknown).toMatch(/Stale · last known state: Pull request open/);
    expect(unknown).toMatch(/Tip Unknown revision/);
    expect(unknown).toMatch(/PR update Unknown/);
    expect(known).toMatch(/#4/);
    expect(known).toMatch(/Tip 1{8}\s/);
    expect(known).toMatch(/2026-12-24T12:00:00\.000Z/);
  });

  it('should keep local names from adding lines to the evidence', () => {
    const screen = render(
      createElement(CheckoutDetails, {
        row: { ...row, name: 'top\nic', path: '/top\nReady to remove' },
        expanded: true,
      }),
    );
    const frame = screen.lastFrame() ?? '';
    screen.unmount();

    expect(frame).toMatch(/top ic · demo\/app/);
    expect(frame).toMatch(/Path \/top Ready to remove/);
  });
});
