import { render } from 'ink-testing-library';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { Header } from '#cli/components/Header';

import type { HeaderProps } from '#cli/components/Header';
import type { View } from '#domain/events';

const BELL = '\u{7}';
const view: View = {
  rows: [],
  activity: [],
  repos: 1,
  streams: 0,
  errors: 0,
  paused: false,
  dryRun: false,
  service: true,
};
const props: HeaderProps = {
  view,
  page: '1',
  attached: true,
  compact: false,
  condensed: false,
  byOutcome: false,
};
const finished: View['activity'][number] = {
  event: 'scan.finished',
  repos: 7,
  remaining: 0,
  removed: 3,
  errors: 0,
  streams: 0,
  v: 1,
  sequence: 1,
  at: '2026-12-24T12:00:00.000Z',
};

/**
 * renders the header as plain text
 * @param fields properties that differ from an attached full header
 * @returns rendered header
 */
function header(fields: Partial<HeaderProps>): string {
  const screen = render(createElement(Header, { ...props, ...fields }));
  const frame = screen.lastFrame() ?? '';
  screen.unmount();

  return frame;
}

describe('rc:Header', () => {
  it('should mark a condensed attached header as view only with its errors', () => {
    const frame = header({ condensed: true, view: { ...view, errors: 2 } });

    expect(frame).toMatch(/AUTO REMOVE · DEGRADED · VIEW ONLY/);
    expect(frame).toMatch(/0 total · 2 errors/);
  });

  it('should keep the page and preview mode visible without inventing a problem when condensed', () => {
    const frame = header({
      condensed: true,
      attached: false,
      page: '3',
      view: { ...view, dryRun: true },
    });

    expect(frame).toMatch(/DRY RUN/);
    expect(frame).toMatch(/Service \[3\]/);
    expect(frame).not.toMatch(/error|degraded|view only/i);
  });

  it('should keep the previous repository total while scanning again', () => {
    const again = { ...view, scanned: 'noon', scanning: `app${BELL}` };

    expect(header({ view: { ...again, activity: [finished] } })).toMatch(
      /7 repos[\s\S]*3 removed last scan/,
    );
    const first = header({ view: again });
    expect(first).toMatch(/1 repo ·[\s\S]*Scanning app/);
    expect(first).not.toContain(BELL);
  });

  it('should show who owns a paused watcher and when it last scanned', () => {
    const frame = header({
      view: { ...view, paused: true, scanned: finished.at },
    });

    expect(frame).toMatch(/VIEW ONLY · PAUSED/);
    expect(frame).toMatch(/Scanned 12:00:00 UTC/);
  });
});
