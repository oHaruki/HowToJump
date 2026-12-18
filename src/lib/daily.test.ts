/**
 * Run with: node --import tsx --test src/lib/daily.test.ts
 *
 * The map of the day: the pack order, the pick inside a pack, and the gap
 * before a map comes round again.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { addDays, dailyPack, dayIndex, pickDaily, type DailyCandidate } from "./daily";

const LADDER = Array.from({ length: 16 }, (_, i) => i + 1);
const bank: DailyCandidate[] = LADDER.flatMap((t) =>
  Array.from({ length: 10 }, (_, i) => ({ entryId: t * 100 + i, tierOrder: t })),
);

test("days are counted in UTC", () => {
  assert.equal(dayIndex("1970-01-02"), 1);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});

test("every pack comes up once in sixteen days", () => {
  const seen = new Set(Array.from({ length: 16 }, (_, i) => dailyPack(addDays("2026-12-18", i), LADDER)));
  assert.equal(seen.size, 16);
});

test("two days in a row are never neighbouring packs", () => {
  for (let i = 0; i < 32; i++) {
    const a = dailyPack(addDays("2026-12-18", i), LADDER)!;
    const b = dailyPack(addDays("2026-12-18", i + 1), LADDER)!;
    assert.ok(Math.abs(a - b) > 1, a + " then " + b);
  }
});

test("empty packs are skipped and the rest still all come up", () => {
  const some = [2, 5, 9, 16];
  const seen = new Set(Array.from({ length: 4 }, (_, i) => dailyPack(addDays("2026-12-18", i), some)));
  assert.deepEqual([...seen].sort((a, b) => a! - b!), some);
});

test("the same day always picks the same map", () => {
  assert.equal(pickDaily("2026-12-18", bank), pickDaily("2026-12-18", [...bank].reverse()));
});

test("the pick is from the day's pack", () => {
  const id = pickDaily("2026-12-18", bank)!;
  assert.equal(Math.floor(id / 100), dailyPack("2026-12-18", LADDER));
});

test("recent maps are skipped while the pack has others", () => {
  const day = "2026-12-18";
  const tier = dailyPack(day, LADDER)!;
  const all = bank.filter((c) => c.tierOrder === tier).map((c) => c.entryId);
  const recent = new Set(all.slice(0, -1));
  assert.equal(pickDaily(day, bank, recent), all.at(-1));
  assert.ok(all.includes(pickDaily(day, bank, new Set(all))!));
});

test("an empty bank picks nothing", () => {
  assert.equal(pickDaily("2026-12-18", []), null);
});
