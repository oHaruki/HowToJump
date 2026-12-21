/** Run with: node --import tsx --test src/lib/gains.test.ts */
import test from "node:test";
import assert from "node:assert/strict";
import { findGains, goalText, ladderValue, pickGains, retryGoal, usualResult, type GainMap, type GainPlay } from "./gains";
import { categoryLevels, playExp, threshold } from "./levels";
import { gradeFor } from "./grading";
import { CATEGORIES } from "./tiers";

let next = 1;
const play = (over: Partial<GainPlay> = {}): GainPlay => ({
  entryId: next++, tierOrder: 8, categories: [CATEGORIES[0]], grade: "B-", missCount: 10,
  noteCount: 1000, accuracy: 96, ...over,
});
const map = (over: Partial<GainMap> = {}): GainMap => ({
  entryId: next++, tierOrder: 8, categories: [CATEGORIES[0]], noteCount: 1000, ...over,
});

test("ladderValue lands on whole numbers at the thresholds", () => {
  assert.equal(ladderValue(0), 0);
  assert.equal(ladderValue(threshold(8)), 8);
  assert.ok(Math.abs(ladderValue((threshold(8) + threshold(9)) / 2) - 8.5) < 1e-9);
  assert.equal(ladderValue(threshold(16) * 2), 16);
});

test("a retry aims at fewer misses, then a full combo, then nothing", () => {
  assert.deepEqual(retryGoal({ grade: "B-", missCount: 10 }), { kind: "misses", misses: 7, from: 10 });
  assert.deepEqual(retryGoal({ grade: "A+", missCount: 1 }), { kind: "misses", misses: 0, from: 1 });
  assert.deepEqual(retryGoal({ grade: "S", missCount: 0 }), { kind: "fc" });
  assert.equal(retryGoal({ grade: "SS", missCount: 0 }), null);
});

test("a usual result scales with the notes and comes from near packs only", () => {
  const plays = [play(), play(), play({ missCount: 20 })];
  assert.equal(usualResult(plays, map({ noteCount: 2000 }))?.misses, 20);
  assert.equal(usualResult(plays, map({ tierOrder: 9 }))?.misses, 15);
  assert.equal(usualResult(plays, map({ tierOrder: 11 })), null);
});

test("a gain is what the real level rules give for that result", () => {
  const plays = Array.from({ length: 14 }, (_, i) =>
    play({ missCount: 4 + i, grade: gradeFor({ missCount: 4 + i, isFc: false, isPerfect: false }), categories: i % 2 ? [CATEGORIES[0]] : [CATEGORIES[0], CATEGORIES[1]] }));
  const maps = [...plays, map(), map({ tierOrder: 9, categories: [CATEGORIES[1], CATEGORIES[2]] })];
  const gains = findGains(plays, maps);
  assert.ok(gains.length > 3);
  for (const g of gains) {
    const m = maps.find((x) => x.entryId === g.entryId)!;
    const had = plays.find((p) => p.entryId === g.entryId);
    const misses = g.goal.kind === "fc" ? 0 : g.goal.misses;
    const accuracy = had ? had.accuracy : usualResult(plays, m)!.accuracy;
    const grade = gradeFor({ missCount: misses, isFc: g.goal.kind === "fc", isPerfect: false });
    const after = [...plays.filter((p) => p !== had), { ...m, grade, missCount: misses, accuracy }];
    const before = categoryLevels(plays)[g.category].exp;
    assert.ok(Math.abs(categoryLevels(after)[g.category].exp - before - g.exp) < 1e-6);
    assert.ok(playExp(m.tierOrder, grade, misses, m.noteCount, accuracy) > 0);
  }
  for (let i = 1; i < gains.length; i++) assert.ok(gains[i - 1].worth >= gains[i].worth);
});

test("nothing to go on gives no gains", () => {
  assert.deepEqual(findGains([], [map()]), []);
});

test("picks mix new maps with retries, and a later turn shows others", () => {
  const plays = Array.from({ length: 12 }, () => play());
  const maps = [...plays, ...Array.from({ length: 12 }, () => map({ categories: [CATEGORIES[1]] }))];
  const gains = findGains(plays, maps);
  const first = pickGains(gains, 6);
  assert.equal(first.length, 6);
  assert.ok(first.some((g) => g.goal.kind === "new") && first.some((g) => g.goal.kind !== "new"));
  const second = pickGains(gains, 6, 1);
  assert.ok(second.every((g) => !first.some((f) => f.entryId === g.entryId)));
});

test("goals read as sentences", () => {
  assert.equal(goalText({ kind: "misses", misses: 7, from: 10 }), "7 misses instead of 10");
  assert.equal(goalText({ kind: "misses", misses: 0, from: 1 }), "No misses instead of 1");
  assert.equal(goalText({ kind: "new", misses: 1 }), "New map, about 1 miss");
});
