import { Box, Text } from 'ink';

import { formatQuantity } from '../quantity';

import type { FC } from 'react';

import type { HeaderProps } from './Header';

/** summarizes the whole inventory regardless of filters */
export type HeaderTotalsProps = Pick<HeaderProps, 'view' | 'compact'>;

/**
 * shows how much is being watched and how recent that knowledge is
 * @param root0 totals props
 * @param root0.view watcher state
 * @param root0.compact whether to stack columns
 * @returns totals with scan progress
 */
export const HeaderTotals: FC<HeaderTotalsProps> = ({ view, compact }) => {
  const { scanning, scanned, streams } = view;
  const last = view.activity.find((event) => event.event === 'scan.finished');
  // a repeated scan counts from zero, so keep the previous total until it ends
  const repos = scanning && scanned ? (last?.repos ?? view.repos) : view.repos;
  const time = scanned?.split('T', 2)[1]?.split('.', 1)[0];

  return (
    <Box
      justifyContent="space-between"
      flexDirection={compact ? 'column' : 'row'}
      columnGap={1}>
      <Box flexShrink={0}>
        <Text dimColor>
          {formatQuantity(repos, 'repo')} ·{' '}
          {formatQuantity(view.rows.length, 'checkout')} ·{' '}
          {formatQuantity(streams, 'stream')}
        </Text>
      </Box>
      {scanning ? (
        <Text dimColor wrap="truncate">
          Scanning {scanning.replace(/\p{Cc}/gu, '')}
        </Text>
      ) : (
        !compact && time && <Text dimColor>Scanned {time} UTC</Text>
      )}
    </Box>
  );
};
