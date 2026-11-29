/** How long a provider keeps a page it loaded, so the next call (servers, then sources) reuses it. */
export const PAGE_TTL_MS = 5 * 60 * 1000;

export interface TtlCacheOptions<V> {
  /** How long a loaded value stays, counted from when its load fulfils. */
  ttlMs: number;
  /** The most entries kept; the least recently used goes first. */
  maxEntries: number;
  /** A value it returns false for is handed back but not kept (e.g. an error page). */
  keep?: (value: V) => boolean;
  now?: () => number;
}

/**
 * Values by key, loaded once: callers asking for the same key share one load, a rejected load is
 * forgotten (the next call tries again), and a value lives `ttlMs`. Keep plain values (HTML text,
 * URLs) and parse them on each call, so no caller can change what another one reads.
 */
export function ttlCache<V>(options: TtlCacheOptions<V>) {
  const now = options.now || Date.now;
  const entries = new Map<string, { value: Promise<V>; expires: number }>();

  const evict = () => {
    const time = now();
    entries.forEach((entry, key) => {
      if (entry.expires <= time) entries.delete(key);
    });
    while (entries.size > options.maxEntries) entries.delete(entries.keys().next().value as string);
  };

  return {
    get(key: string, load: () => Promise<V>): Promise<V> {
      const cached = entries.get(key);
      if (cached && cached.expires > now()) {
        // Most recently used last, so eviction drops the oldest.
        entries.delete(key);
        entries.set(key, cached);
        return cached.value;
      }
      let value: Promise<V>;
      try {
        value = load();
      } catch (error) {
        value = Promise.reject(error);
      }
      const entry = { value, expires: Infinity };
      entries.set(key, entry);
      evict();
      entry.value.then(
        (loaded) => {
          if (entries.get(key) !== entry) return;
          if (options.keep && !options.keep(loaded)) entries.delete(key);
          else entry.expires = now() + options.ttlMs;
        },
        () => {
          if (entries.get(key) === entry) entries.delete(key);
        }
      );
      return entry.value;
    },
    delete(key: string): void {
      entries.delete(key);
    },
  };
}
