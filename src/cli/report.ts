import { homedir } from 'node:os';
import { sep } from 'node:path';
import { styleText } from 'node:util';

import { replaceControls } from './control-characters';
import { formatQuantity } from './quantity';

import type { Row, WatchEvent } from '#domain/events';

/** receives finished lines for each output channel */
export interface ReportOutput {
  info: (line: string) => void;
  problem: (line: string) => void;
}

const REASON_WIDTH = 18;
const SECOND = 1000;

/** accumulates what a single scan has done so far */
interface Progress {
  candidates: Map<string, Row[]>;
  dryRun: boolean;
  started: number;
  removed: number;
  finished: boolean;
}

/**
 * turns the events of a single scan into a readable terminal report
 * @param output destination of each line
 * @returns event sink for the journal
 */
export function createReport(
  output: ReportOutput,
): (record: WatchEvent) => void {
  const progress: Progress = {
    candidates: new Map(),
    dryRun: false,
    started: 0,
    removed: 0,
    finished: false,
  };

  return (record) => {
    switch (record.event) {
      case 'watch.started':
        progress.dryRun = record.dryRun;
        progress.started = Date.parse(record.at);
        output.info(
          record.dryRun
            ? 'Scanning repositories. This is a preview, so nothing will be deleted.'
            : 'Scanning repositories and removing finished checkouts.',
        );
        output.info('');
        break;
      case 'checkout.would_remove':
        progress.candidates.set(record.repo, [
          ...(progress.candidates.get(record.repo) ?? []),
          record,
        ]);
        break;
      case 'checkout.removed':
        // report each deletion at once so an interrupted run still shows it.
        progress.removed++;
        output.info(styleText('green', '✓ Removed  ') + describe(record));
        break;
      case 'error':
        output.problem(describeProblem(record));
        break;
      case 'scan.finished':
        progress.finished = true;
        reportResult(record, progress, output);
        break;
      case 'watch.stopped':
        if (!progress.finished) {
          output.problem(
            `Scan stopped early. ${formatQuantity(progress.removed, 'checkout')} removed.`,
          );
        }
        break;
      default:
    }
  };
}

/**
 * closes the report with the eligible checkouts and the totals
 * @param record end of the scan
 * @param progress accumulated changes
 * @param output destination of each line
 */
function reportResult(
  record: Extract<WatchEvent, { event: 'scan.finished' }>,
  progress: Progress,
  output: ReportOutput,
): void {
  const { candidates, started, removed } = progress;
  for (const line of listCandidates(candidates)) {
    output.info(line);
  }
  const eligible = [...candidates.values()].flat().length;
  if (removed) {
    output.info('');
  }
  const seconds = Math.round((Date.parse(record.at) - started) / SECOND);
  const repositories = formatQuantity(
    record.repos,
    'repository',
    'repositories',
  );
  output.info(
    styleText('bold', describeOutcome(progress, eligible)) +
      `, ${record.remaining - eligible} kept. Scanned ${repositories} in ${seconds}s.`,
  );
  if (record.errors) {
    output.problem(
      `${formatQuantity(record.errors, 'problem')} found. Affected checkouts were kept.`,
    );
  }
  if (eligible) {
    output.info(
      'To delete them permanently, including ignored files, run "auto-sweep clean".',
    );
  }
}

/**
 * names the main result of a preview or a cleanup
 * @param progress accumulated changes
 * @param eligible number of checkouts a preview would remove
 * @returns start of the closing sentence
 */
function describeOutcome(progress: Progress, eligible: number): string {
  const { dryRun, removed } = progress;
  if (dryRun) {
    return eligible
      ? `${formatQuantity(eligible, 'checkout')} ready to remove`
      : 'Nothing to remove';
  }

  return removed
    ? `${formatQuantity(removed, 'checkout')} removed`
    : 'Nothing removed';
}

/**
 * points to the place a failure affects
 * @param record reported failure
 * @returns problem line
 */
function describeProblem(
  record: Extract<WatchEvent, { event: 'error' }>,
): string {
  const location = record.path ? `  ${shorten(record.path)}` : '';

  return styleText('red', '✗ ') + record.reason + location;
}

/**
 * groups eligible checkouts under their repository
 * @param candidates eligible checkouts by repository name
 * @returns report lines in a stable order
 */
function listCandidates(candidates: Map<string, Row[]>): string[] {
  return [...candidates]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([repo, rows]) => [
      `${styleText('bold', repo)} (${rows.length})`,
      ...rows
        .toSorted((a, b) => a.path.localeCompare(b.path))
        .map((row) => '  ' + describe(row)),
      '',
    ]);
}

/**
 * states why a checkout is finished next to its location
 * @param row eligible or removed checkout
 * @returns aligned reason and path
 */
function describe(row: Row): string {
  const pull = row.pr ? `PR #${row.pr}` : 'PR';
  const reason =
    row.reason === 'merged'
      ? `${pull} merged`
      : row.reason === 'closed stack'
        ? `${pull} closed`
        : row.reason.charAt(0).toUpperCase() + row.reason.slice(1);

  return `${reason.padEnd(REASON_WIDTH)} ${shorten(row.path)}`;
}

/**
 * abbreviates the home directory and keeps folder names from rewriting the report
 * @param path absolute path or URL
 * @returns display path
 */
function shorten(path: string): string {
  const home = homedir();
  const location = path.startsWith(home + sep)
    ? '~' + path.slice(home.length)
    : path;

  return replaceControls(location, ' ');
}
