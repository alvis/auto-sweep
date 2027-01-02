import { Box, Text, useWindowSize } from 'ink';

import { useNavigation } from '../hooks/useNavigation';

import { Footer } from './Footer';
import { Header } from './Header';
import { PageContent } from './PageContent';
import { SearchStatus } from './SearchStatus';

import type { FC } from 'react';

import type { WatchControls } from '#application/watch';
import type { View } from '#domain/events';

/** isolates terminal navigation from privileged watcher commands */
export type DashboardProps = WatchControls & {
  view: View;
  attached: boolean;
};

const COMPACT_WIDTH = 65;
const CHROME_ROWS = 14;
const MIN_LINES = 2;
const MIN_WIDTH = 42;
const MIN_HEIGHT = 12;
const FULL_HEIGHT = 18;
const FULL_WIDTH = 56;
const SHORT_CHROME = 9;

/**
 * preserves checkout identity across stack updates, grouping and filtering
 * @param root0 dashboard props
 * @param root0.view current watcher state
 * @param root0.attached whether another process owns the watcher
 * @returns full-screen dashboard
 */
export const Dashboard: FC<DashboardProps> = ({
  view,
  attached,
  ...controls
}) => {
  const navigation = useNavigation({ view, attached, ...controls });
  const { columns, rows } = useWindowSize();
  if (rows < MIN_HEIGHT || columns < MIN_WIDTH) {
    return (
      <Text wrap="truncate" color={view.dryRun ? 'blue' : 'yellow'}>
        {view.dryRun ? 'DRY RUN' : 'AUTO REMOVE'} · Resize to 42×12 · Ctrl+C
      </Text>
    );
  }
  const { page, query, typing, filter } = navigation;
  const condensed = rows < FULL_HEIGHT || columns < FULL_WIDTH;
  const compact = columns < COMPACT_WIDTH;
  const searching = page === '1' && (typing || !!query || !!filter);
  const lines = Math.max(
    MIN_LINES,
    rows -
      (condensed ? SHORT_CHROME : CHROME_ROWS) -
      Number(searching) -
      Number(compact) -
      Number(view.errors > 0),
  );

  return (
    <Box
      flexDirection="column"
      width={columns}
      height={rows - 1}
      overflow="hidden">
      <Header
        view={view}
        page={page}
        attached={attached}
        compact={compact}
        condensed={condensed}
        byOutcome={navigation.byOutcome}
      />
      {searching && (
        <SearchStatus
          visible={navigation.inventory.length}
          total={view.rows.length}
          query={query}
          typing={typing}
          filter={filter}
        />
      )}
      <Box flexDirection="column" overflow="hidden" flexShrink={1}>
        <PageContent
          view={view}
          attached={attached}
          navigation={navigation}
          searching={searching}
          lines={lines}
          compact={compact}
        />
      </Box>
      <Box flexShrink={0} marginTop={condensed ? 0 : 1}>
        <Footer
          page={page}
          columns={columns}
          nested={navigation.help || navigation.inspect}
          typing={typing}
          attached={attached}
          paused={view.paused}
        />
      </Box>
    </Box>
  );
};
