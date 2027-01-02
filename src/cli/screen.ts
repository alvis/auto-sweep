import { render } from 'ink';
import { createElement } from 'react';

import { Dashboard } from './components/Dashboard';

import type { Screen } from '#application/watch';
import type { View } from '#domain/events';

import type { DashboardProps } from './components/Dashboard';

/**
 * renders the initial frame and keeps component-local selection on updates
 * @param props terminal actions and initial state
 * @returns repaint and teardown operations
 */
export function openScreen(props: DashboardProps): Screen {
  const frame = (view: View): ReturnType<typeof createElement> =>
    createElement(Dashboard, { ...props, view: { ...view } });
  const instance = render(frame(props.view), { exitOnCtrlC: false });

  return {
    update: (view) => instance.rerender(frame(view)),
    close: () => instance.unmount(),
  };
}
