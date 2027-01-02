import { describe, expect, it } from 'vitest';

import { createRemovalQueue } from '#application/sweep/removals';

describe('fn:createRemovalQueue', () => {
  it('should run removals one at a time in the order they were queued', async () => {
    const enqueue = createRemovalQueue();
    const gate = Promise.withResolvers<void>();
    const steps: string[] = [];

    const first = enqueue(async () => {
      steps.push('first started');
      await gate.promise;
      steps.push('first ended');
    });
    const second = enqueue(async () => {
      steps.push('second started');
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(steps).toEqual(['first started']);

    gate.resolve();
    await Promise.all([first, second]);

    expect(steps).toEqual(['first started', 'first ended', 'second started']);
  });

  it('should report a failed removal to its caller and still run the next one', async () => {
    const enqueue = createRemovalQueue();

    const failed = enqueue(async () => {
      throw new Error('disk busy');
    });
    const next = enqueue(async () => 'removed');

    await expect(failed).rejects.toEqual(new Error('disk busy'));
    await expect(next).resolves.toBe('removed');
  });
});
