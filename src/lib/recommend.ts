/** Map picks for a player: the star rating to aim at, and maps near it. */

/** Plays with this many misses or fewer show what a player can clear. */
export const CLEAN_MISSES = 5;
/** How many of a player's hardest clean plays set their comfort level. */
const COMFORT_PLAYS = 8;
/** How far above the comfort level the picks aim. */
export const PUSH = 0.25;

export type RecPlay = { stars: number | null; missCount: number };
export type RecMap = { entryId: number; stars: number | null; categories: string[] };

export type Target = {
  stars: number;
  /** What the number comes from. */
  basis: "plays" | "rank" | "start";
};

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The star rating to aim at: a little above the average of the hardest
 * clean plays, else of the hardest plays at all, else a guess from the
 * osu! global rank, else a starting point.
 */
export function targetStars(plays: RecPlay[], globalRank: number | null): Target {
  const rated = plays.filter((p): p is RecPlay & { stars: number } => p.stars != null);
  const clean = rated.filter((p) => p.missCount <= CLEAN_MISSES).map((p) => p.stars);
  if (clean.length >= 3) {
    const top = clean.sort((a, b) => b - a).slice(0, COMFORT_PLAYS);
    return { stars: round2(mean(top) + PUSH), basis: "plays" };
  }
  if (rated.length) {
    const top = rated.map((p) => p.stars).sort((a, b) => b - a).slice(0, 5);
    return { stars: round2(mean(top) - 0.3), basis: "plays" };
  }
  if (globalRank && globalRank > 0) {
    const guess = 12.4 - 1.53 * Math.log10(globalRank);
    return { stars: round2(Math.min(10, Math.max(2.5, guess))), basis: "rank" };
  }
  return { stars: 3, basis: "start" };
}

/** A seeded random number generator (mulberry32). */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Up to `count` maps near `target`, none of them in `played`. The closest
 * few times `count` are shuffled by `seed`, then taken one category at a
 * time so the picks train different things.
 */
export function pickMaps<T extends RecMap>(
  maps: T[],
  target: number,
  played: ReadonlySet<number>,
  count: number,
  seed = 0,
): T[] {
  const open = maps
    .filter((m): m is T & { stars: number } => m.stars != null && !played.has(m.entryId))
    .sort((a, b) => Math.abs(a.stars - target) - Math.abs(b.stars - target) || a.entryId - b.entryId);
  const pool = open.slice(0, Math.max(count * 3, 12));
  const rand = random(seed);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const picked: T[] = [];
  const seen = new Set<string>();
  for (const m of pool) {
    if (picked.length >= count) break;
    const key = m.categories[0] ?? "";
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(m);
  }
  for (const m of pool) {
    if (picked.length >= count) break;
    if (!picked.includes(m)) picked.push(m);
  }
  return picked.sort((a, b) => (a.stars ?? 0) - (b.stars ?? 0));
}
