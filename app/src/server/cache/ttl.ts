/**
 * D-174: a tiny per-server-instance memory for read-only lookups that many requests repeat
 * within seconds (e.g. every slide's audio of the same lesson). It never replaces the database
 * as the source of truth: entries expire after `ttlMs`, and a failed lookup is not kept.
 */
export function ttlCache<T>(ttlMs: number, max = 200) {
  const entries = new Map<string, { until: number; value: Promise<T> }>();
  return {
    get(key: string, load: () => Promise<T>, now = Date.now()): Promise<T> {
      const hit = entries.get(key);
      if (hit && hit.until > now) return hit.value;
      if (hit) entries.delete(key);
      const value = load();
      entries.set(key, { until: now + ttlMs, value });
      value.catch(() => { if (entries.get(key)?.value === value) entries.delete(key); });
      while (entries.size > max) entries.delete(entries.keys().next().value!);
      return value;
    },
    clear() { entries.clear(); },
  };
}
