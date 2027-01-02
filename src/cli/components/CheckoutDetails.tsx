import { Box, Text } from 'ink';

import { replaceControls } from '../control-characters';
import { outcome, OUTCOME_COLORS } from '../inventory';

import type { FC } from 'react';

import type { DisplayRow } from '#domain/events';

/** chooses between a summary and the full evidence of one checkout */
export type CheckoutDetailsProps = { row: DisplayRow; expanded: boolean };

const SHORT_SHA = 8;

/**
 * explains the decision for the selected checkout
 * @param root0 details props
 * @param root0.row selected checkout
 * @param root0.expanded whether to show the full evidence
 */
export const CheckoutDetails: FC<CheckoutDetailsProps> = ({
  row,
  expanded,
}) => (
  <Box
    flexDirection="column"
    borderStyle="single"
    borderColor={OUTCOME_COLORS[outcome(row)]}
    borderRight={false}
    borderTop={false}
    borderBottom={false}
    paddingLeft={1}
    marginTop={1}>
    <Text bold wrap={expanded ? 'wrap' : 'truncate'}>
      {replaceControls(row.name, ' ')} · {row.repo} · {row.kind}{' '}
      {row.pr ? '#' + row.pr : ''}
    </Text>
    <Text wrap={expanded ? 'wrap' : 'truncate'}>
      {row.stale ? 'Stale · last known state: ' : ''}
      {row.reason}
    </Text>
    {expanded && (
      <>
        <Text>Path {replaceControls(row.path, ' ')}</Text>
        <Text>Tip {row.tip?.slice(0, SHORT_SHA) ?? 'Unknown revision'}</Text>
        <Text>
          Latest related PR update{' '}
          {row.updatedAt ? new Date(row.updatedAt).toISOString() : 'Unknown'}
        </Text>
      </>
    )}
  </Box>
);
