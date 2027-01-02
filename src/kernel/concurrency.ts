/**
 * shares an iterator between workers without scheduling an unbounded set of processes
 * @param values independent inputs
 * @param limit maximum simultaneous tasks
 * @param visit operation that handles its own item failures
 */
export async function forEachLimited<T>(
  values: Iterable<T> | AsyncIterable<T>,
  limit: number,
  visit: (value: T) => Promise<void>,
): Promise<void> {
  const iterator = iterate(values);
  const worker = async (): Promise<void> => {
    for (
      let item = await iterator.next();
      !item.done;
      item = await iterator.next()
    ) {
      await visit(item.value);
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
}

/**
 * adapts synchronous and asynchronous sources to one iterator that workers can share
 * @param values independent inputs
 * @yields {unknown} each input in order
 */
async function* iterate<T>(
  values: Iterable<T> | AsyncIterable<T>,
): AsyncGenerator<T> {
  yield* values;
}
