import { render } from 'ink-testing-library';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { Help } from '#cli/components/Help';

describe('rc:Help', () => {
  it('should list watcher controls only for the owning terminal', () => {
    const screen = render(createElement(Help, { attached: false }));
    const owned = screen.lastFrame() ?? '';
    screen.rerender(createElement(Help, { attached: true }));
    const attached = screen.lastFrame() ?? '';
    screen.unmount();

    expect(owned).toMatch(/q stop watcher/);
    expect(attached).toMatch(/Quit detaches/);
    expect(attached).not.toMatch(/stop watcher/);
  });
});
