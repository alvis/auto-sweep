import { Box, Text } from 'ink';

import { outcome } from '../inventory';
import { formatQuantity } from '../quantity';

import type { FC } from 'react';

import type { HeaderProps } from './Header';

/** counts decisions across the whole inventory */
export type HeaderOutcomesProps = Pick<HeaderProps, 'view'>;

/**
 * counts what was removed, what waits and what is protected
 * @param root0 outcome props
 * @param root0.view watcher state
 * @returns one count for each outcome
 */
export const HeaderOutcomes: FC<HeaderOutcomesProps> = ({ view }) => {
  const groups = Map.groupBy(view.rows, outcome);
  const last = view.activity.find((event) => event.event === 'scan.finished');

  return (
    <Box marginY={1} columnGap={2} flexWrap="wrap">
      {view.errors > 0 && (
        <Text color="red">
          ! {formatQuantity(view.errors, 'error')} · see Activity
        </Text>
      )}
      <Text color="cyan">
        ✓{' '}
        {view.dryRun
          ? `${groups.get('Would remove')?.length ?? 0} would remove`
          : `${last?.removed ?? 0} removed last scan`}
      </Text>
      <Text color="blue">◷ {groups.get('Waiting')?.length ?? 0} waiting</Text>
      <Text color="yellow">
        ◆ {groups.get('Protected')?.length ?? 0} protected
      </Text>
    </Box>
  );
};
