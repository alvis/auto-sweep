import type { Outcome } from './inventory';
import type { Page } from './pages';

/** describes which view is open and what it shows */
export interface NavigationState {
  page: Page;
  path: string;
  query: string;
  filter?: Outcome;
  inspect: boolean;
  help: boolean;
  byOutcome: boolean;
  typing: boolean;
}

/** changes the view without affecting the watcher */
export type NavigationAction =
  | { type: 'go-back' }
  | { type: 'toggle-help' }
  | { type: 'open-page'; page: Page }
  | { type: 'toggle-grouping'; path?: string }
  | { type: 'start-search' }
  | { type: 'finish-search' }
  | { type: 'type-query'; text: string }
  | { type: 'erase-query' }
  | { type: 'choose-filter'; filter?: Outcome }
  | { type: 'toggle-inspect'; path: string }
  | { type: 'select'; path: string };

/** opens on the complete inventory, grouped by repository */
export const INITIAL_NAVIGATION: NavigationState = {
  page: '1',
  path: '',
  query: '',
  inspect: false,
  help: false,
  byOutcome: false,
  typing: false,
};

/**
 * applies one keyboard intent so related fields always change together
 * @param state current navigation
 * @param action decoded intent
 * @returns next navigation
 */
export function navigate(
  state: NavigationState,
  action: NavigationAction,
): NavigationState {
  switch (action.type) {
    case 'go-back':
      return goBack(state);
    case 'toggle-help':
      return { ...state, help: !state.help };
    case 'open-page':
      return { ...state, page: action.page, inspect: false };
    case 'toggle-grouping':
      return {
        ...state,
        path: action.path ?? state.path,
        byOutcome: !state.byOutcome,
      };
    case 'start-search':
      return { ...state, typing: true, inspect: false };
    case 'finish-search':
      return { ...state, typing: false };
    case 'type-query':
      return { ...state, query: state.query + action.text };
    case 'erase-query':
      return {
        ...state,
        query: Array.from(state.query).slice(0, -1).join(''),
      };
    case 'choose-filter':
      return { ...state, filter: action.filter, inspect: false };
    case 'toggle-inspect':
      return { ...state, path: action.path, inspect: !state.inspect };
    default:
      // only a selection remains
      return { ...state, path: action.path };
  }
}

/**
 * closes the innermost open layer before clearing the search
 * @param state current navigation
 * @returns navigation with one layer closed
 */
function goBack(state: NavigationState): NavigationState {
  if (state.help) {
    return { ...state, help: false };
  }
  // the activity view closes its own expanded entry
  if (state.page === '2') {
    return state;
  }
  if (state.inspect) {
    return { ...state, inspect: false };
  }

  return { ...state, query: '', typing: false, filter: undefined };
}
