/** runs a removal after every earlier one has ended */
export type Enqueue = <T>(removal: () => Promise<T>) => Promise<T>;

/**
 * runs removals one at a time because they share repository metadata
 * @returns queueing step
 */
export function createRemovalQueue(): Enqueue {
  let last: Promise<unknown> = Promise.resolve();

  return async (removal) => {
    const next = last.then(removal);
    // a failed removal is reported by its caller and must not block the next one
    last = next.catch(() => undefined);

    return next;
  };
}
