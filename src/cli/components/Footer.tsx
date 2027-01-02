import { Text } from 'ink';

import type { FC } from 'react';

import type { Page } from '../pages';

/** selects the shortcuts that apply to the current screen */
export type FooterProps = {
  page: Page;
  columns: number;
  nested: boolean;
  typing: boolean;
  attached: boolean;
  paused: boolean;
};

const SHORT_WIDTH = 52;
const FULL_WIDTH = 78;

/**
 * lists the available keys, dropping the least important ones as the terminal narrows
 * @param root0 footer props
 * @param root0.nested whether help or an inspected checkout is open
 * @param root0.typing whether input goes to the search
 */
export const Footer: FC<FooterProps> = ({ nested, typing, ...screen }) => (
  <Text color="yellow" wrap="truncate">
    {nested
      ? 'Esc back'
      : typing
        ? 'Enter apply  Esc clear'
        : listShortcuts(screen)}
  </Text>
);

/**
 * joins the shortcuts of a view in order of position
 * @param params active view and available width
 * @returns shortcut line
 */
function listShortcuts(params: Omit<FooterProps, 'nested' | 'typing'>): string {
  const { page, columns, attached, paused } = params;
  const full = columns >= FULL_WIDTH;
  const move = '↑↓ Move  ' + (full ? 'Enter Inspect  ' : '↵ View  ');
  const exit = '? Help  q ' + (attached ? 'Detach' : 'Quit');
  if (columns < SHORT_WIDTH) {
    return move + exit;
  }
  const navigation = {
    '1': move + '/ Find  f Filter  ',
    '2': move,
    '3': '',
  }[page];
  const controls =
    full && !attached ? `p ${paused ? 'Resume' : 'Pause'}  r Rescan  ` : '';

  return navigation + controls + exit;
}
