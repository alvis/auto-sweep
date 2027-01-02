import { Activity } from './Activity';
import { Checkouts } from './Checkouts';
import { Help } from './Help';
import { Service } from './Service';

import type { FC } from 'react';

import type { View } from '#domain/events';

import type { Navigation } from '../hooks/useNavigation';

/** provides every view with the same navigation and available space */
export type PageContentProps = {
  view: View;
  attached: boolean;
  navigation: Navigation;
  searching: boolean;
  lines: number;
  compact: boolean;
};

/**
 * shows the view that the keyboard has opened
 * @param root0 page props
 * @param root0.view current watcher state
 * @param root0.attached whether another process owns the watcher
 * @param root0.navigation active view and selection
 * @param root0.searching whether the list is filtered
 * @param root0.lines available terminal rows
 * @param root0.compact whether to shorten columns
 * @returns active view
 */
export const PageContent: FC<PageContentProps> = ({
  view,
  attached,
  navigation,
  searching,
  lines,
  compact,
}) => {
  const { page, help, inventory, selected, inspect, byOutcome } = navigation;
  if (help) {
    return <Help attached={attached} />;
  }
  if (page === '2') {
    return <Activity events={view.activity} lines={lines} />;
  }
  if (page === '3') {
    return <Service service={view.service} attached={attached} />;
  }
  const unfiltered = view.scanned
    ? 'No secondary checkouts found.'
    : 'Scanning repositories…';

  return (
    <Checkouts
      rows={inventory}
      selected={selected}
      lines={lines}
      inspect={inspect}
      compact={compact}
      byOutcome={byOutcome}
      empty={
        searching ? 'No matching checkouts. Esc clears filters.' : unfiltered
      }
    />
  );
};
