import { Box, Text, useInput } from 'ink';
import { useState } from 'react';

import { replaceControls } from '../control-characters';

import type { FC } from 'react';

import type { WatchEvent } from '#domain/events';

/** provides recent events, newest first, and the space available for them */
export type ActivityProps = { events: WatchEvent[]; lines: number };

/**
 * keeps older diagnostics accessible even when the path exceeds the terminal width
 * @param root0 activity props
 * @param root0.events newest events first
 * @param root0.lines visible entries
 * @returns recent events or the expanded entry
 */
export const Activity: FC<ActivityProps> = ({ events, lines }) => {
  const [sequence, setSequence] = useState<number>();
  const [expanded, setExpanded] = useState(false);
  const index = Math.max(
    0,
    events.findIndex((event) => event.sequence === sequence),
  );
  const current = events[index];
  useInput((input, key) => {
    if (!current) {
      return;
    }
    if (key.escape) {
      setExpanded(false);
    }
    if (key.return) {
      setSequence(current.sequence);
      setExpanded(!expanded);
    }
    if (key.downArrow || input === 'j') {
      setSequence(events[(index + 1) % events.length]!.sequence);
    }
    if (key.upArrow || input === 'k') {
      setSequence(
        events[(index + events.length - 1) % events.length]!.sequence,
      );
    }
  });
  if (!current) {
    return <Text>No activity yet.</Text>;
  }
  if (expanded) {
    return (
      <Text>
        {replaceControls(describeEvent(current))}
        {'\n'}Esc back
      </Text>
    );
  }
  const start = Math.max(0, index - lines + 1);

  return (
    <Box flexDirection="column">
      {events.slice(start, start + lines).map((event) => (
        <Text key={event.sequence} inverse={event === current} wrap="truncate">
          {event.at.split('T', 2)[1]?.split('.', 1)[0]}{' '}
          {replaceControls(describeEvent(event))}
        </Text>
      ))}
    </Box>
  );
};

/**
 * formats a single bounded history entry
 * @param event recorded transition
 * @returns activity line
 */
function describeEvent(event: WatchEvent): string {
  if ('name' in event) {
    return event.status + ' ' + event.name + ' · ' + event.reason;
  }
  if (event.event === 'error') {
    return event.reason + ' ' + (event.path ?? '');
  }
  if (event.event === 'scan.finished') {
    return (
      'Scan · ' +
      event.removed +
      ' removed · ' +
      event.errors +
      (event.errors === 1 ? ' error' : ' errors')
    );
  }

  if (event.event === 'checkout.gone') {
    return 'Gone · ' + event.path;
  }

  return event.event;
}
