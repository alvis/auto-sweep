import { describe, expect, it, vi } from 'vitest';

import { readHints } from '#adapters/github/hints';

const run = vi.hoisted(() =>
  vi.fn<(cwd: string, command: string, ...args: string[]) => Promise<string>>(),
);

vi.mock('#adapters/host/process', () => ({ run }));

const record: unknown[] = [
  'main',
  'abc',
  '2026-12-01T00:00:00Z',
  1,
  [{ number: 1 }],
];
const slugs = Array.from({ length: 11 }, (_, index) => 'demo/repo' + index);

describe('fn:readHints', () => {
  it('should probe distinct repositories in batches and fingerprint each record', async () => {
    run.mockResolvedValue(JSON.stringify({ r0: record }));

    const hints = await readHints('/root', [...slugs, ...slugs]);

    expect(run).toHaveBeenCalledTimes(2);
    expect(hints).toEqual(
      new Map(
        ['demo/repo0', 'demo/repo10'].map((slug) => [
          slug,
          { base: 'main', fingerprint: JSON.stringify(record) },
        ]),
      ),
    );
  });

  it('should keep later batches when an earlier one fails', async () => {
    run.mockResolvedValue(JSON.stringify({ r0: record }));
    run.mockRejectedValueOnce(new Error('forbidden'));

    const hints = await readHints('/root', slugs);

    expect([...hints.keys()]).toEqual(['demo/repo10']);
  });

  it.each([
    ['a missing repository', null],
    ['an empty default branch', record.with(0, '')],
    ['a missing default branch', record.with(0, null)],
    ['an empty head commit', record.with(1, '')],
    ['a missing head commit', record.with(1, null)],
    ['a missing push time', record.with(2, null)],
    ['a missing request count', record.with(3, null)],
    ['missing request nodes', record.with(4, null)],
    ['requests counted but not listed', record.with(4, [])],
  ])('should offer no hint for %s', async (_, value) => {
    run.mockResolvedValue(JSON.stringify({ r0: value }));

    await expect(readHints('/root', ['demo/atlas'])).resolves.toEqual(
      new Map(),
    );
  });

  it('should accept a repository without any request', async () => {
    run.mockResolvedValue(
      JSON.stringify({ r0: record.with(3, 0).with(4, []) }),
    );

    const hints = await readHints('/root', ['demo/atlas']);

    expect(hints.has('demo/atlas')).toBe(true);
  });
});
