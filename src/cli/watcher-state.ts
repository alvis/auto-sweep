import type { View } from '#domain/events';

/** names what the watcher is doing right now */
export type WatcherState =
  'STALE' | 'PAUSED' | 'SCANNING' | 'DEGRADED' | 'WATCHING';

/**
 * picks the state a reader should know about first
 * @param view watcher state
 * @returns most significant state
 */
export function describeState(view: View): WatcherState {
  if (view.stale) {
    return 'STALE';
  }
  if (view.paused) {
    return 'PAUSED';
  }
  if (view.scanning) {
    return 'SCANNING';
  }
  if (view.errors) {
    return 'DEGRADED';
  }

  return view.scanned ? 'WATCHING' : 'SCANNING';
}
