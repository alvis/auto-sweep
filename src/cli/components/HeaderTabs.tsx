import { Box, Text } from 'ink';

import { PAGES } from '../pages';

import type { FC } from 'react';

import type { HeaderProps } from './Header';

/** marks the active view and its grouping */
export type HeaderTabsProps = Pick<
  HeaderProps,
  'page' | 'compact' | 'byOutcome'
>;

/**
 * shows the key that opens each view
 * @param root0 tab props
 * @param root0.page active view
 * @param root0.compact whether to shorten the grouping hint
 * @param root0.byOutcome whether groups follow decisions instead of repositories
 * @returns tab bar
 */
export const HeaderTabs: FC<HeaderTabsProps> = ({
  page,
  compact,
  byOutcome,
}) => (
  <Box columnGap={compact ? 1 : 2} flexWrap="wrap" marginBottom={1}>
    {PAGES.map((tab) => {
      const active = tab.page === page;

      return (
        <Text
          key={tab.page}
          bold={active}
          underline={active}
          color={active ? 'cyan' : undefined}>
          {tab.label} [{tab.page}]
        </Text>
      );
    })}
    {page === '1' && (
      <Box flexGrow={1} justifyContent="flex-end">
        <Text dimColor>
          {compact ? '' : 'By '}
          {byOutcome ? 'outcome' : 'repo'} [g]
        </Text>
      </Box>
    )}
  </Box>
);
