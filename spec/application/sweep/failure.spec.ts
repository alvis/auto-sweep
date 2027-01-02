import { describe, expect, it } from 'vitest';

import { Journal } from '#application/journal';
import { reportFailure } from '#application/sweep/failure';

const failures: Array<[string, unknown, string]> = [
  ['a non-error', 'secret', 'Read failed'],
  [
    'an HTTP status',
    Object.assign(new Error('secret'), { stderr: 'x HTTP 502 y' }),
    'Read failed (HTTP 502)',
  ],
  [
    'a timeout',
    Object.assign(new Error('secret'), { killed: true }),
    'Read timed out',
  ],
  [
    'a system code',
    Object.assign(new Error('secret'), { killed: false, code: 'EACCES' }),
    'Read failed (EACCES)',
  ],
  [
    'a missing login',
    Object.assign(new Error('secret'), { code: 1, stderr: 'gh auth login' }),
    'Read failed. Run gh auth status.',
  ],
  ['any other error', new Error('secret'), 'Read failed'],
];

describe('fn:reportFailure', () => {
  it.each(failures)(
    'should explain %s without printing command output',
    (_, error, reason) => {
      const journal = new Journal(
        { dryRun: true, service: false },
        () => undefined,
      );

      reportFailure(journal, { path: '/code/repo', stage: 'Read', error });

      expect(journal.view.activity).toEqual([
        expect.objectContaining({
          event: 'error',
          path: '/code/repo',
          reason,
        }),
      ]);
      expect(journal.failed('/code/repo')).toBe(true);
    },
  );

  it('should mark the owning repository as incomplete when one is named', () => {
    const journal = new Journal(
      { dryRun: true, service: false },
      () => undefined,
    );

    reportFailure(journal, {
      path: '/code/topic',
      stage: 'Read',
      error: undefined,
      owner: '/code/repo',
    });

    expect([
      journal.failed('/code/repo'),
      journal.failed('/code/topic'),
    ]).toEqual([true, false]);
  });
});
