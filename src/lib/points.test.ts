/**
 * Run with: node --import tsx --test src/lib/points.test.ts
 *
 * What a play pays, the daily caps, the streak and the launch gift.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { POINTS, emptyTally, launchPoints, playPoints, streakBonus, takePlay } from "./points";
import { cleanLook, coloursFor, topColours } from "./cosmetics";

test("a pass pays 10, a fail past half pays 3, an early fail nothing", () => {
  assert.equal(playPoints({ passed: true, completion: null }), 10);
  assert.equal(playPoints({ passed: false, completion: 50 }), 3);
  assert.equal(playPoints({ passed: false, completion: 49.9 }), 0);
  assert.equal(playPoints({ passed: false, completion: null }), 0);
});

test("one map pays three times a day", () => {
  const t = emptyTally();
  assert.deepEqual([1, 2, 3, 4].map(() => takePlay(t, 7, 10)), [10, 10, 10, 0]);
  assert.equal(takePlay(t, 8, 10), 10);
});

test("a day's plays stop paying at 200", () => {
  const t = emptyTally();
  let paid = 0;
  for (let i = 0; i < 30; i++) paid += takePlay(t, i, 10);
  assert.equal(paid, POINTS.playsPerDay);
  assert.equal(takePlay(t, 99, 10), 0);
});

test("the last play before the cap pays what is left", () => {
  const t = { total: 195, perMap: new Map() };
  assert.equal(takePlay(t, 1, 10), 5);
});

test("a play worth nothing doesn't use up a map's three", () => {
  const t = emptyTally();
  assert.equal(takePlay(t, 1, 0), 0);
  assert.equal(t.perMap.get(1), undefined);
});

test("the streak counts the days in a row before, up to 50", () => {
  assert.equal(streakBonus(new Set(), "2026-12-19"), 0);
  assert.equal(streakBonus(new Set(["2026-12-18"]), "2026-12-19"), 10);
  assert.equal(streakBonus(new Set(["2026-12-18", "2026-12-16"]), "2026-12-19"), 10);
  const week = new Set(Array.from({ length: 9 }, (_, i) => "2026-12-" + String(10 + i)));
  assert.equal(streakBonus(week, "2026-12-19"), 50);
});

test("the launch gift is 10 a map, at most 1,000", () => {
  assert.equal(launchPoints(0), 0);
  assert.equal(launchPoints(25), 250);
  assert.equal(launchPoints(300), 1000);
});

test("a look keeps only known items in their own slot and pack colours", () => {
  assert.deepEqual(
    cleanLook({ name: "n-grad", font: "mesh", banner: "flow", c1: "#F0D959", c2: "#123456", seed: 4, x: 1 }),
    { name: "n-grad", banner: "flow", c1: "#f0d959", seed: 4 },
  );
  assert.deepEqual(cleanLook(null), {});
  assert.deepEqual(cleanLook({ seed: 1.5 }), {});
});

test("colours run up to the main level's pack, Stone at least", () => {
  assert.equal(coloursFor(null).length, 1);
  assert.equal(coloursFor(6).at(-1)!.name, "Gold");
  assert.deepEqual(topColours(null), ["#777777", "#777777"]);
});
