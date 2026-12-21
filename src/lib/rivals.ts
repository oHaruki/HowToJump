import { compareResults, gradeFor, type ResultShape } from "@/lib/grading";
import { playExp } from "@/lib/levels";

/** Two players set against each other: who leads a map, and what wins it. */

/** How many rivals a player can have. */
export const MAX_RIVALS = 10;

/** A player's best on a map. */
export type Best = ResultShape & { id: number; grade: string; playedAt: Date | null };

/** The better of two bests, negative when the first is. A tie goes to whoever set it first, as on a map's board. */
export function compareBests(a: Best, b: Best): number {
  return (
    compareResults(a, b) ||
    (a.playedAt?.getTime() ?? Infinity) - (b.playedAt?.getTime() ?? Infinity) ||
    a.id - b.id
  );
}

/** A result and when it was set. `landed` is when the site got it. */
export type Moment = ResultShape & { at: Date; landed: Date };

/**
 * The result a rival last took the lead with, or null when they don't lead
 * now or led from the start.
 */
export function lastPass(mine: readonly Moment[], theirs: readonly Moment[]): Moment | null {
  const all = [
    ...mine.map((m) => ({ m, me: true })),
    ...theirs.map((m) => ({ m, me: false })),
  ].sort((a, b) => a.m.at.getTime() - b.m.at.getTime());

  let best: { m: Moment; me: boolean } | null = null;
  let pass: Moment | null = null;
  for (const next of all) {
    if (best && compareResults(next.m, best.m) >= 0) continue;
    if (best && best.me !== next.me) pass = next.me ? null : next.m;
    best = next;
  }
  return best && !best.me ? pass : null;
}

/** What beats a result. */
export type WinGoal =
  | { kind: "misses"; misses: number }
  | { kind: "fc"; over: number | null }
  | { kind: "accuracy"; over: number };

/** The result that beats `theirs`, or null when it is a 100%. `mine` is the viewer's best, if any. */
export function winGoal(theirs: Omit<Best, "id" | "playedAt">, mine?: ResultShape | null): WinGoal | null {
  if (theirs.grade === "SSS") return null;
  if (theirs.grade === "SS") return { kind: "fc", over: theirs.accuracy };
  const level = mine && mine.gradeRank === theirs.gradeRank && mine.missCount === theirs.missCount;
  if (level && theirs.accuracy != null) return { kind: "accuracy", over: theirs.accuracy };
  return theirs.missCount > 0
    ? { kind: "misses", misses: theirs.missCount - 1 }
    : { kind: "fc", over: null };
}

export const missText = (n: number) => n.toLocaleString("en") + (n === 1 ? " miss" : " misses");

/** A goal in a few words: "6 misses or fewer". */
export function winText(goal: WinGoal | null): string {
  if (!goal) return "Can't be beaten";
  if (goal.kind === "misses") return missText(goal.misses) + (goal.misses ? " or fewer" : "");
  if (goal.kind === "accuracy") return "Same misses, over " + goal.over.toFixed(2) + "%";
  return "Full combo" + (goal.over != null ? " over " + goal.over.toFixed(2) + "%" : "");
}

/** EXP the map would pay on top of now once the goal is met, at the same accuracy. */
export function winExp(
  goal: WinGoal | null,
  map: { tierOrder: number; noteCount: number | null },
  mine: { grade: string; missCount: number; accuracy: number | null } | null,
): number {
  if (!goal || goal.kind === "accuracy") return 0;
  const misses = goal.kind === "misses" ? goal.misses : 0;
  const grade = gradeFor({ missCount: misses, isFc: goal.kind === "fc", isPerfect: false });
  const accuracy = mine?.accuracy ?? null;
  const now = mine ? playExp(map.tierOrder, mine.grade, mine.missCount, map.noteCount, accuracy) : 0;
  return Math.max(0, playExp(map.tierOrder, grade, misses, map.noteCount, accuracy) - now);
}
