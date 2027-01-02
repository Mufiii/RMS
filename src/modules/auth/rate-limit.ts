/**
 * In-memory login throttle. Enough for a single instance
 * (docs/02-architecture.md §5): a key that reaches its limit of failures in
 * 15 minutes stays locked for the rest of the window.
 */
const WINDOW_MS = 15 * 60 * 1000;
/** Past this many keys, expired ones are swept so made-up usernames can't grow memory forever. */
const SWEEP_AT = 1000;

export type Limit = { key: string; max: number };
type Entry = { failures: number; windowStart: number };
const store = new Map<string, Entry>();

function current(key: string, now: number): Entry | undefined {
  const e = store.get(key);
  if (e && now - e.windowStart > WINDOW_MS) {
    store.delete(key);
    return undefined;
  }
  return e;
}

export function isLocked(limits: Limit[], now = Date.now()): boolean {
  return limits.some((l) => (current(l.key, now)?.failures ?? 0) >= l.max);
}

export function recordFailure(limits: Limit[], now = Date.now()): void {
  if (store.size >= SWEEP_AT) for (const key of store.keys()) current(key, now);
  for (const { key } of limits) {
    const e = current(key, now);
    if (e) e.failures += 1;
    else store.set(key, { failures: 1, windowStart: now });
  }
}

/** Takes back one reserved attempt that turned out to be a success. */
export function releaseAttempt(key: string): void {
  const e = store.get(key);
  if (e && --e.failures <= 0) store.delete(key);
}

export function clearFailures(key: string): void {
  store.delete(key);
}

export function resetRateLimiter(): void {
  store.clear();
}
