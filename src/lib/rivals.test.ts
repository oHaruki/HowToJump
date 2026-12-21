/** Run with: node --import tsx --test src/lib/rivals.test.ts */
import test from "node:test";
import assert from "node:assert/strict";
import { gradeFor, gradeRank } from "./grading";
import { compareBests, lastPass, winExp, winGoal, winText, type Best, type Moment } from "./rivals";

let id = 1;
const best = (missCount: number, over: Partial<Best> = {}): Best => {
  const grade = over.grade ?? gradeFor({ missCount, isFc: false, isPerfect: false });
  return { id: id++, missCount, accuracy: 97, playedAt: new Date(0), ...over, grade, gradeRank: gradeRank(grade) };
};
const at = (hour: number, missCount: number, accuracy = 97): Moment => {
  const { gradeRank: rank } = best(missCount);
  const d = new Date(hour * 3_600_000);
  return { gradeRank: rank, missCount, accuracy, at: d, landed: d };
};

test("a tie goes to whoever set it first", () => {
  assert.ok(compareBests(best(3), best(4)) < 0);
  assert.ok(compareBests(best(3, { playedAt: new Date(5) }), best(3, { playedAt: new Date(1) })) > 0);
  assert.ok(compareBests(best(3, { playedAt: null }), best(3)) > 0);
});

test("a pass is the play that took the lead, not a later improvement", () => {
  assert.equal(lastPass([at(1, 9)], [at(2, 7), at(5, 4)])?.at.getTime(), 2 * 3_600_000);
});

test("a rival who led from the start never passed", () => {
  assert.equal(lastPass([at(3, 9)], [at(1, 7), at(5, 4)]), null);
});

test("an improvement that isn't enough keeps the pass open", () => {
  assert.equal(lastPass([at(1, 9), at(4, 8)], [at(2, 7)])?.missCount, 7);
});

test("winning a map back clears the pass, and losing it again opens a new one", () => {
  assert.equal(lastPass([at(1, 9), at(4, 5)], [at(2, 7)]), null);
  assert.equal(lastPass([at(1, 9), at(4, 5)], [at(2, 7), at(6, 3)])?.missCount, 3);
});

test("an equal result doesn't pass", () => {
  assert.equal(lastPass([at(1, 5)], [at(2, 5)]), null);
  assert.equal(lastPass([], [at(2, 5)]), null);
  assert.equal(lastPass([at(2, 5)], []), null);
});

test("the goal is one that beats the rival", () => {
  assert.equal(winText(winGoal(best(7))), "6 misses or fewer");
  assert.equal(winText(winGoal(best(2))), "1 miss or fewer");
  assert.equal(winText(winGoal(best(1))), "0 misses");
  assert.equal(winText(winGoal(best(0))), "Full combo");
  assert.equal(winText(winGoal(best(0, { grade: "SS", accuracy: 98.5 }))), "Full combo over 98.50%");
  assert.equal(winText(winGoal(best(7), best(7, { accuracy: 90 }))), "Same misses, over 97.00%");
  assert.equal(winGoal(best(0, { grade: "SSS" })), null);
});

test("the goal's EXP is over what the map pays now", () => {
  const map = { tierOrder: 12, noteCount: 1200 };
  const mine = best(9);
  const gain = winExp({ kind: "misses", misses: 4 }, map, mine);
  assert.ok(gain > 0);
  assert.ok(winExp({ kind: "misses", misses: 4 }, map, null) > gain);
  assert.equal(winExp(null, map, mine), 0);
});
