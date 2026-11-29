/**
 * `fn` over `items` with at most `limit` calls running at once, results in `items` order. It fails
 * as a sequential loop would: after the first failure no new call starts, the running ones finish,
 * and it rejects with the error of the lowest index that failed (every lower index had already
 * started). No rejection is left unhandled.
 */
export function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  const errors: { index: number; error: unknown }[] = [];
  let next = 0;

  const worker = async (): Promise<void> => {
    while (next < items.length && errors.length === 0) {
      const index = next++;
      try {
        results[index] = await fn(items[index] as T, index);
      } catch (error) {
        errors.push({ index, error });
      }
    }
  };

  const workers = Math.min(Math.max(1, Math.floor(limit) || 1), items.length);
  return Promise.all(Array.from({ length: workers }, worker)).then(() => {
    if (errors.length) throw errors.reduce((first, e) => (e.index < first.index ? e : first)).error;
    return results;
  });
}
