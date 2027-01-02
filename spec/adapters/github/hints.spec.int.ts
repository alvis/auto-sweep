import { describe, expect, it } from 'vitest';

import { readHints } from '#adapters/github/hints';

describe('fn:readHints', () => {
  it('should read the default branch of a public repository', async () => {
    const hints = await readHints(process.cwd(), ['alvis/xception']);

    expect([...hints]).toEqual([
      ['alvis/xception', { base: 'master', fingerprint: expect.any(String) }],
    ]);
  });

  it('should leave out a repository that GitHub does not show', async () => {
    const hints = await readHints(process.cwd(), ['alvis/no-such-repository']);

    expect(hints.size).toBe(0);
  });
});
