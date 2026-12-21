/** Run with: node --import tsx --test src/lib/history.test.ts */
import test from "node:test";
import assert from "node:assert/strict";
import { bestsOver, everyDay, rankTicks } from "./history";

const at = (n: number) => new Date(Date.UTC(2026, 11, n));
const pass = (day: number, missCount: number, gradeRank: number, passed = true) => ({
  passed, gradeRank, missCount, accuracy: 95, playedAt: at(day),
});

test("bests keep only passes that beat the ones before", () => {
  const plays = [pass(5, 3, 6), pass(4, 9, 9), pass(3, 1, 4, false), pass(2, 7, 8), pass(1, 12, 10)];
  assert.deepEqual(bestsOver(plays).map((p) => p.missCount), [12, 7, 3]);
});

test("a day without a level keeps the one before it", () => {
  const level = { tierOrder: 5, progress: 10 };
  const days = everyDay(
    [{ day: "2026-12-30", exp: 100, ...level }, { day: "2027-01-02", exp: 200, ...level }],
    "2027-01-03",
  );
  assert.deepEqual(days.map((d) => [d.day, d.exp]), [
    ["2026-12-30", 100], ["2026-12-31", 100], ["2027-01-01", 100], ["2027-01-02", 200], ["2027-01-03", 200],
  ]);
  assert.deepEqual(everyDay([], "2027-01-03"), []);
});

test("rank lines fall on round places, with first when it's in sight", () => {
  assert.deepEqual(rankTicks(1, 4), [1, 2, 3, 4]);
  assert.deepEqual(rankTicks(0.5, 18.2), [1, 5, 10, 15]);
  assert.deepEqual(rankTicks(120, 390), [200, 300]);
});
