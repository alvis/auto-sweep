import { useInput } from 'ink';
import { useReducer } from 'react';

import { orderInventory } from '../inventory';
import { decodeKey } from '../keyboard';
import { INITIAL_NAVIGATION, navigate } from '../navigation';

import type { WatchControls } from '#application/watch';
import type { DisplayRow, View } from '#domain/events';

import type { NavigationState } from '../navigation';

/** binds keyboard input to one watcher */
export interface NavigationParams extends WatchControls {
  view: View;
  attached: boolean;
}

/** describes what the keyboard has selected */
export interface Navigation extends Omit<NavigationState, 'path'> {
  inventory: DisplayRow[];
  selected: number;
}

/**
 * routes input to search, navigation or watcher controls
 * @param params current inventory and permitted commands
 * @returns active view and selection
 */
export function useNavigation(params: NavigationParams): Navigation {
  const { view, attached, onQuit, onPause, onScan } = params;
  const [{ path, ...state }, dispatch] = useReducer(
    navigate,
    INITIAL_NAVIGATION,
  );
  const inventory = orderInventory(view.rows, state);
  // follow the checkout rather than its position, which changes on every scan
  const selected = Math.max(
    0,
    inventory.findIndex((row) => row.path === path),
  );
  useInput((input, key) => {
    const intent = decodeKey(input, key, {
      ...state,
      attached,
      rows: view.rows,
      inventory,
      selected,
    });
    switch (intent?.type) {
      case 'quit':
        onQuit();
        break;
      case 'pause':
        onPause();
        break;
      case 'scan':
        onScan();
        break;
      default:
        if (intent) {
          dispatch(intent);
        }
    }
  });

  return { ...state, inventory, selected };
}
