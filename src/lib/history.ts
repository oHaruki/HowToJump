import { compareResults } from "@/lib/grading";
import { addDays } from "@/lib/daily";

/** Reading a player's stored plays and levels back as a story over time. */

type Pass = {
  passed: boolean;
  gradeRank: number | null;
  missCount: number;
  accuracy: number | null;
  playedAt: Date;
};

/** The passes that beat every one before them, oldest first. */
export function bestsOver<T extends Pass>(plays: readonly T[]): T[] {
  const result = (p: Pass) => ({ gradeRank: p.gradeRank ?? 999, missCount: p.missCount, accuracy: p.accuracy });
  const out: T[] = [];
  for (const p of plays.filter((x) => x.passed).sort((a, b) => a.playedAt.getTime() - b.playedAt.getTime())) {
    const last = out[out.length - 1];
    if (!last || compareResults(result(p), result(last)) < 0) out.push(p);
  }
  return out;
}

export type LevelDay = { day: string; exp: number; tierOrder: number | null; progress: number | null };

/** Where site_config marks the daily levels of every player as recorded. */
export const HISTORY_KEY = "history_start";

/** A player's places on the main leaderboard at the end of a day. */
export type RankDay = { day: string; global: number; country: number | null };

/** The places to draw lines at between two, at most six: round steps, and first when it's in sight. */
export function rankTicks(best: number, worst: number): number[] {
  const steps = [1, 2, 5].flatMap((n) => [1, 10, 100, 1000, 10000, 100000].map((m) => n * m)).sort((a, b) => a - b);
  const step = steps.find((s) => (worst - best) / s <= 4) ?? steps[steps.length - 1];
  const ticks = best <= 1 && step > 1 ? [1] : [];
  for (let at = Math.ceil(best / step) * step; at <= worst; at += step) if (at > 0) ticks.push(at);
  return ticks;
}

/** One entry for every day from the first to `today`, a day without one keeping the level before it. */
export function everyDay(days: readonly LevelDay[], today: string): LevelDay[] {
  if (!days.length) return [];
  const byDay = new Map(days.map((d) => [d.day, d]));
  const out: LevelDay[] = [];
  let last = days[0];
  for (let day = days[0].day; day <= today; day = addDays(day, 1)) {
    last = byDay.get(day) ?? last;
    out.push({ ...last, day });
  }
  return out;
}
