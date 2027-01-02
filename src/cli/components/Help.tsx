import { Text } from 'ink';

import type { FC } from 'react';

/** limits the listed controls to those the session accepts */
export type HelpProps = { attached: boolean };

/**
 * explains every keyboard shortcut
 * @param root0 help props
 * @param root0.attached whether another process owns the watcher
 */
export const Help: FC<HelpProps> = ({ attached }) => (
  <Text>
    ↑ ↓ or j k select · Enter inspect · Esc back · 1–3 views{'\n'}g group · f
    filter · / search repo, checkout or #PR{'\n'}
    {attached
      ? 'Service controls are disabled. Quit detaches.'
      : 'p pause/resume · r rescan · q stop watcher'}
  </Text>
);
