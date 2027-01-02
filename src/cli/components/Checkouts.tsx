import { Box, Text } from 'ink';

import { replaceControls } from '../control-characters';
import { windowRows } from '../inventory';

import { CheckoutDetails } from './CheckoutDetails';
import { CheckoutLine, DECISION_WIDTH, PR_WIDTH } from './CheckoutLine';

import type { FC } from 'react';

import type { DisplayRow } from '#domain/events';

/** provides the filtered inventory and the space available for it */
export type CheckoutsProps = {
  rows: DisplayRow[];
  selected: number;
  lines: number;
  inspect: boolean;
  compact: boolean;
  byOutcome: boolean;
  empty: string;
};

/**
 * shows the reason inline and expands the selected checkout without losing its group
 * @param root0 list props
 * @param root0.rows filtered inventory
 * @param root0.selected index of the selected checkout
 * @param root0.lines terminal rows available to the list
 * @param root0.inspect whether the selected checkout replaces the list
 * @param root0.compact whether to hide the tool column
 * @param root0.byOutcome whether groups follow decisions instead of repositories
 * @param root0.empty message shown without any checkout
 */
export const Checkouts: FC<CheckoutsProps> = ({
  rows,
  selected,
  lines,
  inspect,
  compact,
  byOutcome,
  empty,
}) => {
  const current = rows[selected];
  if (!current) {
    return <Text>{empty}</Text>;
  }
  const visible = windowRows(rows, { selected, lines, byOutcome });

  return (
    <Box flexDirection="column">
      {!inspect && (
        <>
          <Box>
            <Box flexGrow={1}>
              <Text dimColor> CHECKOUT</Text>
            </Box>
            <Text dimColor>
              {compact ? '' : 'TYPE '}
              {'PR'.padEnd(PR_WIDTH)}
              {(byOutcome ? 'REPOSITORY' : 'DECISION').padEnd(DECISION_WIDTH)}
            </Text>
          </Box>
          {visible.map(({ row, heading }) => (
            <Box key={row.path} flexDirection="column">
              {heading && (
                <Text bold color="blue" wrap="truncate">
                  ─ {replaceControls(heading, ' ')} ─
                </Text>
              )}
              <CheckoutLine
                row={row}
                active={row.path === current.path}
                byOutcome={byOutcome}
                compact={compact}
              />
            </Box>
          ))}
        </>
      )}
      <CheckoutDetails row={current} expanded={inspect} />
    </Box>
  );
};
