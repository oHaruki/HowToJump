import {
  BEST_PLAYS, MAIN_BEST, levelFromExp, mainLevel, playExp, threshold, type Level,
} from "@/lib/levels";
import { gradeFor } from "@/lib/grading";
import { CATEGORIES, TIERS, normalizeCategories } from "@/lib/tiers";

/** Which maps would raise a player's level the most, and with what result. */

export type GainPlay = {
  entryId: number;
  tierOrder: number;
  categories: readonly string[];
  grade: string;
  missCount: number;
  noteCount: number | null;
  accuracy: number | null;
};

export type GainMap = {
  entryId: number;
  tierOrder: number;
  categories: readonly string[];
  noteCount: number | null;
};

/** The result to go for: fewer misses on a played map, a full combo, or a usual result on a new one. */
export type Goal =
  | { kind: "misses"; misses: number; from: number }
  | { kind: "fc" }
  | { kind: "new"; misses: number };

export type Gain = {
  entryId: number;
  goal: Goal;
  /** The category it moves the most. */
  category: string;
  /** EXP added to that category. */
  exp: number;
  /** That category's level before and after. */
  before: Level;
  after: Level;
  /** The main level's new pack, when it reaches one. */
  mainPack: number | null;
  /** How far the main level moves along the ladder, in packs. */
  worth: number;
};

/** The share of a map's misses a retry aims to lose. */
export const RETRY_CUT = 0.3;
/** How many of a player's results show what they usually get. */
const USUAL_PLAYS = 3;
/** Notes a misscount is read over when a map's own count is unknown. */
const PLAIN_NOTES = 1000;

/** An EXP total as one unrounded number along the ladder: 13.681 is a way into Emerald. */
export function ladderValue(exp: number): number {
  const { tierOrder } = levelFromExp(exp);
  const at = tierOrder ?? 0;
  if (at >= TIERS.length) return at;
  const from = at ? threshold(at) : 0;
  return at + (exp - from) / (threshold(at + 1) - from);
}

const mainValue = (values: number[]) =>
  values.slice().sort((a, b) => b - a).slice(0, MAIN_BEST).reduce((s, v) => s + v, 0) / MAIN_BEST;

type Worth = { entryId: number; exp: number };
const sumBest = (plays: Worth[]) => plays.slice(0, BEST_PLAYS).reduce((s, p) => s + p.exp, 0);

/** A player's counting plays per category, ready to try results against. */
function book(plays: readonly GainPlay[]) {
  const lists = new Map<string, Worth[]>(CATEGORIES.map((c) => [c, []]));
  for (const p of plays) {
    const exp = playExp(p.tierOrder, p.grade, p.missCount, p.noteCount, p.accuracy);
    for (const c of normalizeCategories(p.categories)) lists.get(c)?.push({ entryId: p.entryId, exp });
  }
  for (const [c, list] of lists) {
    // One more than counts, since a retry takes its old result out.
    lists.set(c, list.sort((a, b) => b.exp - a.exp).slice(0, BEST_PLAYS + 1));
  }
  const exps = new Map([...lists].map(([c, list]) => [c, sumBest(list)]));
  const values = new Map([...exps].map(([c, exp]) => [c, ladderValue(exp)]));
  return { lists, exps, values, main: mainValue([...values.values()]) };
}

type Book = ReturnType<typeof book>;

/** What one result on a map does to the levels, or null when it moves nothing. */
function gainOf(b: Book, map: GainMap, exp: number, goal: Goal): Gain | null {
  const after = new Map(b.exps);
  for (const c of normalizeCategories(map.categories)) {
    const list = b.lists.get(c);
    if (!list) continue;
    const next = list.filter((p) => p.entryId !== map.entryId);
    next.push({ entryId: map.entryId, exp });
    after.set(c, sumBest(next.sort((x, y) => y.exp - x.exp)));
  }

  let best: { category: string; move: number } | null = null;
  const values = new Map(b.values);
  for (const [c, total] of after) {
    if (total === b.exps.get(c)) continue;
    const v = ladderValue(total);
    values.set(c, v);
    const move = v - b.values.get(c)!;
    if (total > b.exps.get(c)! && (!best || move > best.move)) best = { category: c, move };
  }
  if (!best) return null;

  const levels = (exps: Map<string, number>) => mainLevel([...exps.values()].map(levelFromExp), 0).tierOrder;
  const [packBefore, packAfter] = [levels(b.exps), levels(after)];
  return {
    entryId: map.entryId,
    goal,
    category: best.category,
    exp: after.get(best.category)! - b.exps.get(best.category)!,
    before: levelFromExp(b.exps.get(best.category)!),
    after: levelFromExp(after.get(best.category)!),
    mainPack: packAfter != null && packAfter > (packBefore ?? 0) ? packAfter : null,
    worth: mainValue([...values.values()]) - b.main,
  };
}

const median = (xs: number[]) => {
  const s = xs.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/**
 * The misscount and accuracy to expect on a new map: the median of the
 * player's results in its pack, scaled to its notes, from its own categories
 * where there are enough. The packs around it fill in when there are too
 * few, the one below with half as many misses again. Null with nothing near.
 */
export function usualResult(
  plays: readonly GainPlay[],
  map: GainMap,
): { misses: number; accuracy: number | null } | null {
  const near = (order: number) => plays.filter((p) => p.tierOrder === order);
  let from = near(map.tierOrder);
  let harder = 1;
  if (from.length < USUAL_PLAYS) from = [...from, ...near(map.tierOrder + 1)];
  if (!from.length) {
    from = near(map.tierOrder - 1);
    harder = 1.5;
  }
  if (!from.length) return null;

  const wanted = new Set(normalizeCategories(map.categories));
  const alike = from.filter((p) => normalizeCategories(p.categories).some((c) => wanted.has(c)));
  if (alike.length >= USUAL_PLAYS) from = alike;

  const rate = median(from.map((p) => p.missCount / (p.noteCount || PLAIN_NOTES)));
  const accs = from.flatMap((p) => (p.accuracy == null ? [] : [p.accuracy]));
  return {
    misses: Math.ceil(rate * (map.noteCount || PLAIN_NOTES) * harder),
    accuracy: accs.length ? median(accs) : null,
  };
}

/** The next result to go for on a map already played, or null once it is a full combo. */
export function retryGoal(play: { grade: string; missCount: number }): Goal | null {
  if (play.grade === "SSS" || play.grade === "SS") return null;
  if (play.missCount === 0) return { kind: "fc" };
  const cut = Math.max(1, Math.round(play.missCount * RETRY_CUT));
  return { kind: "misses", misses: play.missCount - cut, from: play.missCount };
}

/** Every map worth playing, the one that moves the main level most first. */
export function findGains(plays: readonly GainPlay[], maps: readonly GainMap[]): Gain[] {
  if (!plays.length) return [];
  const b = book(plays);
  const played = new Map(plays.map((p) => [p.entryId, p]));
  const out: Gain[] = [];
  for (const map of maps) {
    const had = played.get(map.entryId);
    let goal: Goal | null;
    let accuracy: number | null;
    if (had) {
      goal = retryGoal(had);
      accuracy = had.accuracy;
    } else {
      const usual = usualResult(plays, map);
      goal = usual && { kind: "new", misses: usual.misses };
      accuracy = usual?.accuracy ?? null;
    }
    if (!goal) continue;
    const misses = goal.kind === "fc" ? 0 : goal.misses;
    const grade = gradeFor({ missCount: misses, isFc: goal.kind === "fc", isPerfect: false });
    const gain = gainOf(b, map, playExp(map.tierOrder, grade, misses, map.noteCount, accuracy), goal);
    if (gain) out.push(gain);
  }
  return out.sort((x, y) => y.worth - x.worth || y.exp - x.exp || x.entryId - y.entryId);
}

/**
 * Up to `count` of the best gains, at most half on maps already played while
 * there are new ones, and at most two per category while others are left.
 * `turn` steps to the next set.
 */
export function pickGains(gains: readonly Gain[], count: number, turn = 0): Gain[] {
  let left = gains.slice();
  let picked: Gain[] = [];
  const turns = Math.max(1, Math.ceil(Math.min(gains.length, count * 5) / count));
  for (let t = 0; t <= turn % turns; t++) {
    picked = [];
    const perCategory = new Map<string, number>();
    let retries = 0;
    for (const strict of [true, false]) {
      for (const g of left) {
        if (picked.length >= count) break;
        if (picked.includes(g)) continue;
        const retry = g.goal.kind !== "new";
        const n = perCategory.get(g.category) ?? 0;
        if (strict && (n >= 2 || (retry && retries >= Math.ceil(count / 2)))) continue;
        picked.push(g);
        perCategory.set(g.category, n + 1);
        if (retry) retries++;
      }
    }
    left = left.filter((g) => !picked.includes(g));
  }
  return picked.sort((x, y) => y.worth - x.worth || y.exp - x.exp);
}

/** The goal in words: "7 misses instead of 10". */
export function goalText(goal: Goal): string {
  const count = (n: number) => (n === 1 ? "1 miss" : n === 0 ? "no misses" : n + " misses");
  if (goal.kind === "fc") return "Full combo it";
  if (goal.kind === "misses") {
    const text = count(goal.misses) + " instead of " + goal.from;
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  return "New map, about " + count(goal.misses);
}
