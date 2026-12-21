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
