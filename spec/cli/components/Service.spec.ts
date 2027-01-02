import { render } from 'ink-testing-library';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { Service } from '#cli/components/Service';

describe('rc:Service', () => {
  it('should suggest a preview install only to a foreground owner', () => {
    const screen = render(
      createElement(Service, { service: false, attached: false }),
    );
    const owned = screen.lastFrame() ?? '';
    screen.rerender(createElement(Service, { service: true, attached: true }));
    const attached = screen.lastFrame() ?? '';
    screen.unmount();

    expect(owned).toMatch(/Foreground watcher[\s\S]*install --dry-run/);
    expect(attached).toMatch(/Background service[\s\S]*Read-only/);
  });
});
