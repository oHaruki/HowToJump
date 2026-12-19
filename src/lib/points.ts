import { addDays } from "@/lib/daily";

/** What earns points, and how much. */

export const POINTS = {
  pass: 10,
  fail: 3,
  /** How far into the map, in percent, a fail has to get to pay. */
  failFrom: 50,
  /** Most a day's plays pay together. */
  playsPerDay: 200,
  /** Most times one map pays in a day. */
  timesPerMap: 3,
  firstOfDay: 75,
  streakStep: 10,
  streakMost: 50,
  daily: 30,
  best: 25,
  clear: 50,
  fc: 75,
  pack: 500,
  launchPerMap: 10,
  launchMost: 1000,
} as const;

/** What one play pays before the caps, or 0. */
export function playPoints(play: { passed: boolean; completion: number | null }): number {
  if (play.passed) return POINTS.pass;
  return play.completion != null && play.completion >= POINTS.failFrom ? POINTS.fail : 0;
}

/** A day's play points so far: the total, and how often each map paid. */
export type DayTally = { total: number; perMap: Map<number, number> };

export const emptyTally = (): DayTally => ({ total: 0, perMap: new Map() });

/** What a play pays after the day's caps. Counts it into the tally when it pays. */
export function takePlay(tally: DayTally, entryId: number, amount: number): number {
  const times = tally.perMap.get(entryId) ?? 0;
  if (amount <= 0 || times >= POINTS.timesPerMap) return 0;
  const paid = Math.min(amount, POINTS.playsPerDay - tally.total);
  if (paid <= 0) return 0;
  tally.total += paid;
  tally.perMap.set(entryId, times + 1);
  return paid;
}

/** The streak bonus for a day: 10 for each day in a row before it that was played, up to 50. */
export function streakBonus(played: ReadonlySet<string>, day: string): number {
  let run = 0;
  while (played.has(addDays(day, -(run + 1)))) run++;
  return Math.min(POINTS.streakMost, run * POINTS.streakStep);
}

/** The one time launch gift: 10 for each map on a profile, up to 1,000. */
export function launchPoints(maps: number): number {
  return Math.min(POINTS.launchMost, Math.max(0, maps) * POINTS.launchPerMap);
}

/** A point row's key in words, for the points history. */
export function pointReason(key: string): string {
  const kind = key.split(":")[0];
  switch (kind) {
    case "play": return "Played a map";
    case "day": return "First play of the day";
    case "streak": return "Streak bonus";
    case "motd": return "Played the map of the day";
    case "best": return "New personal best";
    case "clear": return "First clear of a map";
    case "fc": return "New full combo";
    case "pack": return "Reached a new pack";
    case "launch": return "Welcome gift for your scores so far";
    case "buy": return "Bought an item";
    case "roll": return "New banner pattern";
    default: return "Points";
  }
}
