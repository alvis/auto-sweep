import { describe, expect, it } from 'vitest';

import { forEachLimited } from '#kernel/concurrency';

describe('fn:forEachLimited', () => {
  it('should visit every value once without exceeding the limit', async () => {
    const visited: number[] = [];
    const active = new Set<number>();
    const peaks: number[] = [];

    await forEachLimited([1, 2, 3, 4, 5], 2, async (value) => {
      active.add(value);
      peaks.push(active.size);
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      active.delete(value);
      visited.push(value);
    });

    expect(visited.toSorted()).toEqual([1, 2, 3, 4, 5]);
    expect(Math.max(...peaks)).toBe(2);
  });

  it('should consume an asynchronous source', async () => {
    const source = async function* (): AsyncGenerator<string> {
      yield 'first';
      yield 'second';
    };
    const visited: string[] = [];

    await forEachLimited(source(), 3, async (value) => {
      visited.push(value);
    });

    expect(visited).toEqual(['first', 'second']);
  });

  it('should surface a failure from a visit', async () => {
    const failure = new Error('visit failed');

    await expect(
      forEachLimited([1], 1, async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
  });
});
