import { Text } from 'ink';

import type { FC } from 'react';

import type { Outcome } from '../inventory';

/** describes the active search and how much it hides */
export type SearchStatusProps = {
  visible: number;
  total: number;
  query: string;
  typing: boolean;
  filter?: Outcome;
};

/**
 * reminds the reader that the list is filtered
 * @param root0 search props
 * @param root0.visible number of matching checkouts
 * @param root0.total number of checkouts
 * @param root0.query search text
 * @param root0.typing whether the search field has focus
 * @param root0.filter selected outcome
 * @returns search line
 */
export const SearchStatus: FC<SearchStatusProps> = ({
  visible,
  total,
  query,
  typing,
  filter,
}) => (
  <Text color="cyan" wrap="truncate">
    {visible} of {total} · {filter ?? 'All'} · /{query}
    {typing ? '▏' : '  Esc clear'}
  </Text>
);
