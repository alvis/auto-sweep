import { render } from 'ink-testing-library';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { CheckoutLine } from '#cli/components/CheckoutLine';

import type { DisplayRow } from '#domain/events';

const BELL = '\u{7}';
const row: DisplayRow = {
  name: 'topic',
  repo: 'demo/app',
  kind: 'Git',
  path: '/topic',
  status: 'PREVIEW',
  reason: 'merged',
};

/**
 * renders one line as plain text
 * @param fields checkout evidence that differs from the base row
 * @param byOutcome whether the last column names the repository
 * @returns rendered line
 */
function line(fields: Partial<DisplayRow>, byOutcome = false): string {
  const screen = render(
    createElement(CheckoutLine, {
      row: { ...row, ...fields },
      active: false,
      byOutcome,
      compact: false,
    }),
  );
  const frame = screen.lastFrame() ?? '';
  screen.unmount();

  return frame;
}

describe('rc:CheckoutLine', () => {
  it.each<[string, Partial<DisplayRow>]>([
    ['✓ Would remove', {}],
    ['! Stale', { stale: true }],
    [
      '◷ Waiting #9',
      { status: 'WAITING', reason: 'Related request #9 is open' },
    ],
    ['◷ Waiting', { status: 'WAITING', reason: 'Later' }],
    ['◷ PR open', { status: 'OPEN' }],
    ['◆ Locked', { status: 'LOCKED' }],
    ['! Check failed', { status: 'ERROR' }],
    ['◷ Watching', { status: 'WATCHING' }],
  ])('should show %s for %j', (decision, fields) => {
    expect(line(fields)).toContain(decision);
  });

  it.each([
    [
      'Stale workspace',
      'jj working copy is stale. Review it before running jj workspace update-stale.',
    ],
    [
      'Check metadata',
      'Cannot verify checkout. Check local Git or jj metadata.',
    ],
    [
      'No comparison',
      'GitHub comparison unavailable (404). The tip may be local only.',
    ],
    ['Local changes', 'Local changes or nonempty working copy'],
    ['Default branch', 'Default branch'],
  ])('should shorten the protection to %s', (label, reason) => {
    const text = line({ status: 'PROTECTED', reason });

    expect(text).toMatch(new RegExp(String.raw`◆ ${label}\s*$`));
  });

  it('should keep a name with control characters on its own line', () => {
    const text = line({ name: `top${BELL}\nic` });

    expect(text.split('\n')).toHaveLength(1);
    expect(text).toMatch(/top {2}ic .*Would remove/);
  });

  it('should name the repository instead of the decision when grouped by outcome', () => {
    expect(line({}, true)).toContain('✓ demo/app');
  });
});
