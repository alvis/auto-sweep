/** identifies the local checkout and the reason for its current disposition */
export interface Row {
  path: string;
  repo: string;
  kind: 'Git' | 'jj';
  name: string;
  status:
    | 'OPEN'
    | 'WAITING'
    | 'WATCHING'
    | 'LOCKED'
    | 'PROTECTED'
    | 'PREVIEW'
    | 'REMOVED'
    | 'ERROR';
  reason: string;
  tip?: string;
  pr?: number;
}

/** keeps display-only metadata out of the JSONL change detector */
export interface DisplayRow extends Row {
  updatedAt?: number;
  stale?: boolean;
}

/** carries the latest complete inventory and a bounded activity history */
export interface View {
  rows: DisplayRow[];
  activity: WatchEvent[];
  repos: number;
  streams: number;
  paused: boolean;
  dryRun: boolean;
  service: boolean;
  scanned?: string;
  scanning?: string;
  stale?: boolean;
  errors: number;
}

/** represents one versioned JSONL record */
export type WatchEvent = Payload & { v: 1; at: string; sequence: number };
/** carries the fields specific to each kind of record */
export type Payload =
  | ({
      event: 'checkout.kept' | 'checkout.removed' | 'checkout.would_remove';
    } & Row)
  | { event: 'checkout.gone'; path: string }
  | { event: 'watch.started'; dryRun: boolean; service: boolean }
  | {
      event: 'scan.finished';
      repos: number;
      remaining: number;
      errors: number;
      removed: number;
      streams: number;
    }
  | { event: 'watch.paused' | 'watch.resumed' | 'watch.stopped' }
  | { event: 'error'; reason: string; path?: string };
