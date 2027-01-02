import type { DisplayRow } from '#domain/events';

/** orders the review filters by the consequence of cleanup */
export const OUTCOMES = [
  'Would remove',
  'Waiting',
  'Protected',
  'Needs attention',
] as const;

/** groups checkouts by the decision a reader has to make */
export type Outcome = (typeof OUTCOMES)[number];

/** colors each decision the same way in every view */
export const OUTCOME_COLORS: Record<Outcome, string> = {
  'Would remove': 'cyan',
  'Waiting': 'blue',
  'Protected': 'yellow',
  'Needs attention': 'red',
};

/** describes the presentation independently of watcher state */
export interface Layout {
  byOutcome: boolean;
  query: string;
  filter?: Outcome;
}

/**
 * maps detailed checkout states to a small set of review filters
 * @param row current disposition
 * @returns human-readable decision group
 */
export function outcome(row: DisplayRow): Outcome {
  if (row.stale || row.status === 'ERROR') {
    return 'Needs attention';
  }
  if (row.status === 'PREVIEW') {
    return 'Would remove';
  }
  if (row.status === 'LOCKED' || row.status === 'PROTECTED') {
    return 'Protected';
  }

  return 'Waiting';
}

/**
 * sorts the complete inventory first so filtering never changes repository rank
 * @param rows latest scan
 * @param layout grouping and search controls
 * @returns visible rows with contiguous groups, newest activity first
 */
export function orderInventory(
  rows: DisplayRow[],
  layout: Layout,
): DisplayRow[] {
  const ordered = rows.toSorted(
    (a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0),
  );
  const grouped = Map.groupBy(ordered, (row) =>
    layout.byOutcome ? outcome(row) : row.repo,
  );
  const keys: readonly string[] = layout.byOutcome
    ? OUTCOMES
    : [...grouped.keys()];
  const query = layout.query.toLowerCase();

  return keys
    .flatMap((key) => grouped.get(key) ?? [])
    .filter((row) => {
      if (layout.filter && outcome(row) !== layout.filter) {
        return false;
      }
      if (query.startsWith('#')) {
        return (
          row.pr !== undefined && String(row.pr).startsWith(query.slice(1))
        );
      }

      return [row.name, row.repo, row.kind, String(row.pr ?? '')].some(
        (value) => value.toLowerCase().includes(query),
      );
    });
}

/**
 * counts headings as terminal lines and keeps the selected row in view
 * @param rows ordered checkouts
 * @param params visible height and cursor
 * @param params.selected index of the selected checkout
 * @param params.lines available terminal rows
 * @param params.byOutcome group by decision instead of repository
 * @returns display rows with a heading at each group boundary
 */
export function windowRows(
  rows: DisplayRow[],
  params: { selected: number; lines: number; byOutcome: boolean },
): Array<{ row: DisplayRow; heading?: string }> {
  const { selected, lines, byOutcome } = params;
  const group = (row: DisplayRow): string =>
    byOutcome ? outcome(row) : row.repo;
  let start = selected;
  let height = 2;
  while (start > 0) {
    const extra = group(rows[start]!) === group(rows[start - 1]!) ? 1 : 2;
    if (height + extra > lines) {
      break;
    }
    start--;
    height += extra;
  }
  const visible: Array<{ row: DisplayRow; heading?: string }> = [];
  let previous: string | undefined;
  let remaining = lines;
  for (let index = start; index < rows.length; index++) {
    const row = rows[index]!;
    const name = group(row);
    const heading = name !== previous ? name : undefined;
    remaining -= heading ? 2 : 1;
    if (remaining < 0) {
      break;
    }
    visible.push({ row, heading });
    previous = name;
  }

  return visible;
}
