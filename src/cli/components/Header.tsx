import { Box } from 'ink';

import { HeaderCondensed } from './HeaderCondensed';
import { HeaderOutcomes } from './HeaderOutcomes';
import { HeaderTabs } from './HeaderTabs';
import { HeaderTitle } from './HeaderTitle';
import { HeaderTotals } from './HeaderTotals';

import type { FC } from 'react';

import type { View } from '#domain/events';

import type { Page } from '../pages';

/** combines watcher state with the active view */
export type HeaderProps = {
  view: View;
  page: Page;
  attached: boolean;
  compact: boolean;
  condensed: boolean;
  byOutcome: boolean;
};

/**
 * keeps deletion mode and whole-inventory totals visible while filters change
 * @param root0 header props
 * @param root0.view watcher state
 * @param root0.page active view
 * @param root0.attached whether another process owns the watcher
 * @param root0.compact whether to stack columns
 * @param root0.condensed whether to reduce the header to two lines
 * @param root0.byOutcome whether groups follow decisions instead of repositories
 * @returns two lines when condensed, otherwise one section per concern
 */
export const Header: FC<HeaderProps> = ({
  view,
  page,
  attached,
  compact,
  condensed,
  byOutcome,
}) =>
  condensed ? (
    <HeaderCondensed view={view} page={page} attached={attached} />
  ) : (
    <Box flexDirection="column" flexShrink={0}>
      <HeaderTitle view={view} attached={attached} />
      <HeaderTotals view={view} compact={compact} />
      <HeaderOutcomes view={view} />
      <HeaderTabs page={page} compact={compact} byOutcome={byOutcome} />
    </Box>
  );
