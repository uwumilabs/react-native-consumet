import { mapLimit } from '../../src/providers/common/concurrency';
import { ttlCache } from '../../src/providers/common/ttl-cache';

/** A promise and the functions that settle it. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('mapLimit', () => {
  it('runs at most `limit` calls at once and keeps the input order', async () => {
    let running = 0;
    let most = 0;
    const result = await mapLimit([30, 10, 20, 0, 5], 2, async (ms, index) => {
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, ms));
      running--;
      return index * 10;
    });

    expect(result).toEqual([0, 10, 20, 30, 40]);
    expect(most).toBe(2);
  });

  it('rejects with the lowest failing index, as a sequential loop would', async () => {
    const calls = [deferred<string>(), deferred<string>(), deferred<string>()];
    const started: number[] = [];
    const run = mapLimit([0, 1, 2], 3, (i) => {
      started.push(i);
      return calls[i]!.promise;
    });

    calls[2]!.reject(new Error('third'));
    await flush();
    calls[0]!.reject(new Error('first'));
    calls[1]!.resolve('second');

    await expect(run).rejects.toThrow('first');
    expect(started).toEqual([0, 1, 2]);
  });

  it('starts nothing new after a failure, and waits for the calls already running', async () => {
    const started: number[] = [];
    const slow = deferred<number>();
    const run = mapLimit([0, 1, 2, 3], 2, (i) => {
      started.push(i);
      if (i === 0) return slow.promise;
      if (i === 1) return Promise.reject(new Error('second'));
      return Promise.resolve(i);
    });

    await flush();
    expect(started).toEqual([0, 1]);
    let settled = false;
    run.catch(() => (settled = true));
    await flush();
    expect(settled).toBe(false);

    slow.resolve(0);
    await expect(run).rejects.toThrow('second');
    expect(started).toEqual([0, 1]);
  });

  it('catches a call that throws before returning a promise', async () => {
    await expect(
      mapLimit([1], 1, () => {
        throw new Error('sync');
      })
    ).rejects.toThrow('sync');
  });

  it('treats an empty list and a limit below one sensibly', async () => {
    await expect(mapLimit([], 3, async () => 1)).resolves.toEqual([]);
    await expect(mapLimit([1, 2], 0, async (n) => n * 2)).resolves.toEqual([2, 4]);
  });

  it('leaves no rejection unhandled', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    try {
      await mapLimit([0, 1, 2], 3, (i) => (i > 0 ? Promise.reject(new Error(`e${i}`)) : Promise.resolve(i))).catch(
        () => undefined
      );
      await flush();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});

describe('ttlCache', () => {
  const clock = () => {
    let time = 0;
    return { now: () => time, advance: (ms: number) => (time += ms) };
  };

  it('shares one load between callers asking at the same time', async () => {
    const cache = ttlCache<string>({ ttlMs: 1000, maxEntries: 4 });
    const load = jest.fn(async () => 'page');

    const [a, b] = await Promise.all([cache.get('k', load), cache.get('k', load)]);

    expect([a, b]).toEqual(['page', 'page']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps a value for ttlMs after its load fulfils, then loads again', async () => {
    const time = clock();
    const cache = ttlCache<number>({ ttlMs: 1000, maxEntries: 4, now: time.now });
    let n = 0;
    const load = async () => ++n;

    expect(await cache.get('k', load)).toBe(1);
    time.advance(999);
    expect(await cache.get('k', load)).toBe(1);
    time.advance(1);
    expect(await cache.get('k', load)).toBe(2);
  });

  it('forgets a failed load, so the next call tries again', async () => {
    const cache = ttlCache<string>({ ttlMs: 1000, maxEntries: 4 });
    await expect(cache.get('k', async () => Promise.reject(new Error('down')))).rejects.toThrow('down');
    await expect(cache.get('k', async () => 'up')).resolves.toBe('up');
  });

  it('hands back a value `keep` refuses, without keeping it', async () => {
    const cache = ttlCache<{ ok: boolean }>({ ttlMs: 1000, maxEntries: 4, keep: (v) => v.ok });
    const load = jest.fn(async () => ({ ok: false }));

    expect(await cache.get('k', load)).toEqual({ ok: false });
    await cache.get('k', load);

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('drops the least recently used entry when full', async () => {
    const cache = ttlCache<string>({ ttlMs: 1000, maxEntries: 2 });
    const load = jest.fn(async () => 'v');
    await cache.get('a', load);
    await cache.get('b', load);
    await cache.get('a', load); // a is now the most recent
    await cache.get('c', load); // evicts b

    load.mockClear();
    await cache.get('a', load);
    await cache.get('b', load);

    expect(load).toHaveBeenCalledTimes(1);
  });

  it('turns a load that throws before returning a promise into a rejection', async () => {
    const cache = ttlCache<string>({ ttlMs: 1000, maxEntries: 4 });
    await expect(
      cache.get('k', () => {
        throw new Error('sync');
      })
    ).rejects.toThrow('sync');
  });
});
