import type { Journal } from '../journal';

/** locates a failure and the repository whose evidence it leaves incomplete */
export interface Failure {
  path: string;
  /** operation being attempted */
  stage: string;
  error: unknown;
  /** repository or folder to check again, the path itself by default */
  owner?: string;
}

/**
 * records a failure so that affected checkouts are kept
 * @param journal running session
 * @param failure what went wrong and where
 */
export function reportFailure(journal: Journal, failure: Failure): void {
  const { path, stage, error, owner = path } = failure;
  journal.fail(owner);
  journal.emit({ event: 'error', path, reason: explainFailure(error, stage) });
}

/**
 * explains a failing operation without printing potentially sensitive command output
 * @param error caught process or filesystem failure
 * @param stage operation being attempted
 * @returns safe diagnostic text
 */
function explainFailure(error: unknown, stage: string): string {
  if (!(error instanceof Error)) {
    return stage + ' failed';
  }
  const stderr = 'stderr' in error ? String(error.stderr) : '';
  const status = /HTTP \d{3}\b/.exec(stderr)?.[0];
  if (status) {
    return stage + ' failed (' + status + ')';
  }
  if ('killed' in error && error.killed) {
    return stage + ' timed out';
  }
  if ('code' in error && typeof error.code === 'string') {
    return stage + ' failed (' + error.code + ')';
  }
  if (/auth login|authentication required/i.test(stderr)) {
    return stage + ' failed. Run gh auth status.';
  }

  return stage + ' failed';
}
