import { describe, expect, it } from 'vitest';

import { INITIAL_NAVIGATION, navigate } from '#cli/navigation';

import type { NavigationAction, NavigationState } from '#cli/navigation';

const searching: NavigationState = {
  ...INITIAL_NAVIGATION,
  query: 'ab',
  typing: true,
  filter: 'Waiting',
};

const EMOJI = '\u{1F600}';

describe('fn:navigate', () => {
  it('should close one layer at a time before clearing the search', () => {
    const back: NavigationAction = { type: 'go-back' };
    const layered = { ...searching, help: true, inspect: true };

    const first = navigate(layered, back);
    const second = navigate(first, back);
    const third = navigate(second, back);

    expect([first, second, third]).toEqual([
      { ...layered, help: false },
      { ...searching, inspect: false },
      INITIAL_NAVIGATION,
    ]);
  });

  it('should leave escape on the activity page to the activity view', () => {
    const state: NavigationState = { ...searching, page: '2' };

    expect(navigate(state, { type: 'go-back' })).toBe(state);
  });

  it('should keep the selected checkout when regrouping without one', () => {
    const state = { ...INITIAL_NAVIGATION, path: '/a' };

    expect(navigate(state, { type: 'toggle-grouping' })).toEqual({
      ...state,
      byOutcome: true,
    });
  });

  it('should erase a whole emoji rather than half of it', () => {
    expect(
      navigate(
        { ...INITIAL_NAVIGATION, query: `a${EMOJI}` },
        { type: 'erase-query' },
      ).query,
    ).toBe('a');
  });
});
