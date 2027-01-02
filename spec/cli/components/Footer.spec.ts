import { render } from 'ink-testing-library';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { Footer } from '#cli/components/Footer';

import type { FooterProps } from '#cli/components/Footer';

const owned: FooterProps = {
  page: '1',
  columns: 100,
  nested: false,
  typing: false,
  attached: false,
  paused: false,
};

describe('rc:Footer', () => {
  it.each<[string, Partial<FooterProps>]>([
    ['p Resume', { paused: true }],
    ['p Pause', {}],
    ['/ Find  f Filter  ? Help  q Detach', { attached: true }],
    ['? Help  q Detach', { page: '3', attached: true }],
    ['Enter apply  Esc clear', { typing: true }],
    ['Esc back', { nested: true }],
  ])('should offer %s for %j', (shortcuts, fields) => {
    const screen = render(createElement(Footer, { ...owned, ...fields }));
    const frame = screen.lastFrame();
    screen.unmount();

    expect(frame).toContain(shortcuts);
  });
});
