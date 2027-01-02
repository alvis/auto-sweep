import { Box, Text } from 'ink';

import { describeState } from '../watcher-state';

import type { FC } from 'react';

import type { HeaderProps } from './Header';

/** shows who owns the watcher and what it may delete */
export type HeaderTitleProps = Pick<HeaderProps, 'view' | 'attached'>;

/**
 * states the deletion mode next to the watcher state
 * @param root0 title props
 * @param root0.view watcher state
 * @param root0.attached whether another process owns the watcher
 * @returns first header line
 */
export const HeaderTitle: FC<HeaderTitleProps> = ({ view, attached }) => {
  const calm = view.paused ? 'yellow' : 'cyan';

  return (
    <Box justifyContent="space-between" flexWrap="wrap" columnGap={1}>
      <Text color="cyan" bold>
        ⎇ auto-sweep
      </Text>
      <Text color={view.dryRun ? 'blue' : 'yellow'}>
        {view.dryRun ? 'DRY RUN · no deletions' : 'AUTO REMOVE · permanent'}
      </Text>
      <Text color={view.stale || view.errors ? 'red' : calm}>
        {attached ? 'VIEW ONLY · ' : ''}
        {describeState(view)}
      </Text>
    </Box>
  );
};
