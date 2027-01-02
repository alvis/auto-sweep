import { Box, Text } from 'ink';

import { PAGES } from '../pages';
import { formatQuantity } from '../quantity';
import { describeState } from '../watcher-state';

import type { FC } from 'react';

import type { HeaderProps } from './Header';

/** needs no layout options because it always takes two lines */
export type HeaderCondensedProps = Pick<
  HeaderProps,
  'view' | 'page' | 'attached'
>;

/**
 * keeps the deletion mode visible in a terminal too small for the full header
 * @param root0 header props
 * @param root0.view watcher state
 * @param root0.page active view
 * @param root0.attached whether another process owns the watcher
 * @returns two-line header
 */
export const HeaderCondensed: FC<HeaderCondensedProps> = ({
  view,
  page,
  attached,
}) => (
  <Box flexDirection="column" flexShrink={0}>
    <Text bold color={view.dryRun ? 'blue' : 'yellow'} wrap="truncate">
      {view.dryRun ? 'DRY RUN' : 'AUTO REMOVE'} · {describeState(view)}
      {attached ? ' · VIEW ONLY' : ''}
    </Text>
    <Text color="cyan" wrap="truncate">
      {PAGES.find((tab) => tab.page === page)?.label} [{page}] ·{' '}
      {view.rows.length} total
      {view.errors ? ' · ' + formatQuantity(view.errors, 'error') : ''}
    </Text>
  </Box>
);
