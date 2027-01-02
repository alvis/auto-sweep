import { Box, Text } from 'ink';

import { replaceControls } from '../control-characters';
import { outcome, OUTCOME_COLORS } from '../inventory';

import type { FC } from 'react';

import type { DisplayRow } from '#domain/events';

/** adapts one line to the selection, grouping and terminal width */
export type CheckoutLineProps = {
  row: DisplayRow;
  active: boolean;
  byOutcome: boolean;
  compact: boolean;
};

/** aligns pull request numbers under their heading */
export const PR_WIDTH = 7;
/** aligns decisions under their heading */
export const DECISION_WIDTH = 20;
const TOOL_WIDTH = 5;
const MARKS = {
  'Would remove': '✓',
  'Waiting': '◷',
  'Protected': '◆',
  'Needs attention': '!',
};

/**
 * reserves fixed columns for request numbers and decisions even with long branch names
 * @param root0 line props
 * @param root0.row checkout evidence
 * @param root0.active whether this checkout is selected
 * @param root0.byOutcome whether the last column names the repository
 * @param root0.compact whether to hide the tool column
 */
export const CheckoutLine: FC<CheckoutLineProps> = ({
  row,
  active,
  byOutcome,
  compact,
}) => {
  const group = outcome(row);

  return (
    <Box>
      <Box flexGrow={1} flexShrink={1} minWidth={0} marginRight={1}>
        <Text inverse={active} wrap="truncate">
          {active ? '› ' : '  '}
          {replaceControls(row.name, ' ')}
        </Text>
      </Box>
      <Box flexShrink={0}>
        <Text inverse={active}>
          {compact ? '' : row.kind.padEnd(TOOL_WIDTH)}
          {(row.pr ? '#' + row.pr : '—').padEnd(PR_WIDTH)}
        </Text>
        <Box width={DECISION_WIDTH}>
          <Text inverse={active} color={OUTCOME_COLORS[group]} wrap="truncate">
            {MARKS[group]} {byOutcome ? row.repo : describeDecision(row)}
          </Text>
        </Box>
      </Box>
    </Box>
  );
};

/**
 * distinguishes blocked, preview and waiting states without relying on color
 * @param row checkout evidence
 * @returns short status
 */
function describeDecision(row: DisplayRow): string {
  if (row.stale) {
    return 'Stale';
  }
  switch (row.status) {
    case 'PREVIEW':
      return 'Would remove';
    case 'WAITING':
      return 'Waiting ' + (/#\d+/.exec(row.reason)?.[0] ?? '');
    case 'OPEN':
      return 'PR open';
    case 'LOCKED':
      return 'Locked';
    case 'PROTECTED':
      if (row.reason.startsWith('jj working copy is stale')) {
        return 'Stale workspace';
      }
      if (row.reason.startsWith('Cannot verify')) {
        return 'Check metadata';
      }
      if (row.reason.startsWith('GitHub comparison')) {
        return 'No comparison';
      }

      return row.reason.startsWith('Local changes')
        ? 'Local changes'
        : row.reason;
    case 'ERROR':
      return 'Check failed';
    default:
      return 'Watching';
  }
}
