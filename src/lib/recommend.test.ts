/**
 * Run with: node --import tsx --test src/lib/recommend.test.ts
 *
 * Map picks: the star rating a player is pointed at, and the maps chosen
 * near it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { PUSH, pickMaps, targetStars, type RecMap } from "./recommend";

test("the target sits a little above the hardest clean plays", () => {
  const plays = [5, 5.5, 6, 6.5].map((stars) => ({ stars, missCount: 1 }));
  assert.equal(targetStars(plays, null).stars, 5.75 + PUSH);
});

test("plays with many misses don't raise the target", () => {
  const plays = [
    ...[5, 5, 5].map((stars) => ({ stars, missCount: 0 })),
    { stars: 9, missCount: 40 },
  ];
  assert.equal(targetStars(plays, null).stars, 5 + PUSH);
});

test("with few clean plays the target sits below the hardest plays", () => {
  const t = targetStars([{ stars: 7, missCount: 20 }], null);
  assert.deepEqual(t, { stars: 6.7, basis: "plays" });
});

test("without plays the osu! rank gives a guess, kept in range", () => {
  assert.equal(targetStars([], 10_000).basis, "rank");
  assert.ok(targetStars([], 1_000).stars > targetStars([], 100_000).stars);
  assert.equal(targetStars([], 1).stars, 10);
  assert.equal(targetStars([], 50_000_000).stars, 2.5);
  assert.deepEqual(targetStars([], null), { stars: 3, basis: "start" });
});

const bank: RecMap[] = Array.from({ length: 60 }, (_, i) => ({
  entryId: i + 1,
  stars: 3 + i * 0.1,
  categories: [["Jumps", "Flow", "Speed"][i % 3]],
}));

test("picks are near the target and leave played maps out", () => {
  const played = new Set([21, 22]);
  const picks = pickMaps(bank, 5, played, 6, 1);
  assert.equal(picks.length, 6);
  for (const m of picks) {
    assert.ok(!played.has(m.entryId));
    assert.ok(Math.abs(m.stars! - 5) <= 1.1, String(m.stars));
  }
});

test("picks spread over categories and come easiest first", () => {
  const picks = pickMaps(bank, 5, new Set(), 3, 7);
  assert.equal(new Set(picks.map((m) => m.categories[0])).size, 3);
  assert.deepEqual(picks.map((m) => m.stars), [...picks.map((m) => m.stars)].sort((a, b) => a! - b!));
});

test("the same seed gives the same picks, another seed can differ", () => {
  const a = pickMaps(bank, 5, new Set(), 6, 3).map((m) => m.entryId);
  assert.deepEqual(pickMaps(bank, 5, new Set(), 6, 3).map((m) => m.entryId), a);
  const others = [4, 5, 6, 7, 8].map((s) => pickMaps(bank, 5, new Set(), 6, s).map((m) => m.entryId).join());
  assert.ok(others.some((o) => o !== a.join()));
});

test("a bank with nothing left to play picks nothing", () => {
  assert.deepEqual(pickMaps(bank, 5, new Set(bank.map((m) => m.entryId)), 6), []);
});
