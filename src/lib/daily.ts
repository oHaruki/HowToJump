/** The map of the day: which pack a day falls on, and which of its maps. */

/** Days before a map can be picked again. */
export const DAILY_GAP = 120;

export type DailyCandidate = { entryId: number; tierOrder: number };

const DAY_MS = 86_400_000;

/** A day as "YYYY-MM-DD" in UTC. */
export function dayKey(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/** Days since 1970-01-01 for a "YYYY-MM-DD" key. */
export function dayIndex(day: string): number {
  return Math.floor(Date.parse(day + "T00:00:00Z") / DAY_MS);
}

/** The key `n` days after `day`. */
export function addDays(day: string, n: number): string {
  return dayKey(new Date(Date.parse(day + "T00:00:00Z") + n * DAY_MS));
}

/** When the day after `day` starts, in ms. */
export function dayEnd(day: string): number {
  return Date.parse(day + "T00:00:00Z") + DAY_MS;
}

/** FNV-1a over the key, as an unsigned 32 bit number. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** The step through the packs: 7 where it reaches every pack, else the next that does. */
function stride(n: number): number {
  for (const s of [7, 5, 3]) if (s < n && gcd(s, n) === 1) return s;
  return 1;
}

/** The pack a day falls on, out of the packs that have maps, lowest first. */
export function dailyPack(day: string, packs: number[]): number | null {
  if (!packs.length) return null;
  const sorted = [...new Set(packs)].sort((a, b) => a - b);
  const i = (((dayIndex(day) * stride(sorted.length)) % sorted.length) + sorted.length) % sorted.length;
  return sorted[i];
}

/**
 * The entry for a day: the day's pack, then a map in it chosen by the
 * date's hash, leaving out `recent` unless that leaves none.
 */
export function pickDaily(
  day: string,
  candidates: DailyCandidate[],
  recent: ReadonlySet<number> = new Set(),
): number | null {
  const tier = dailyPack(day, candidates.map((c) => c.tierOrder));
  if (tier == null) return null;
  const inPack = candidates
    .filter((c) => c.tierOrder === tier)
    .map((c) => c.entryId)
    .sort((a, b) => a - b);
  const fresh = inPack.filter((id) => !recent.has(id));
  const pool = fresh.length ? fresh : inPack;
  return pool[hash(day) % pool.length];
}
