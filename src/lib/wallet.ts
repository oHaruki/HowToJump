import { and, desc, eq, gte, inArray, isNull, like, sql as raw } from "drizzle-orm";
import { db } from "@/lib/db";
import { dailyMaps, entries, pointEntries, scores, userLevels, users } from "@/lib/schema";
import { MAIN_LEVEL } from "@/lib/levels";
import { boardOrder, getDailyMap } from "@/lib/queries";
import { dayKey } from "@/lib/daily";
import { POINTS, emptyTally, pointReason, streakBonus, takePlay, type DayTally } from "@/lib/points";
import { CROWN_MAPS, PACKUP_DAYS, cleanLook, type Earned, type Look } from "@/lib/cosmetics";
import { TIERS } from "@/lib/tiers";

/** Points: the ledger each player's balance is summed from. */

type Row = typeof pointEntries.$inferInsert;

/** A play on a bank map, with what it pays before the day's caps. */
export type PaidPlay = { osuScoreId: number; entryId: number; day: string; amount: number };

/** A one-off reward, such as a first clear, keyed so it pays once. */
export type Gain = { key: string; amount: number; day?: string | null; entryId?: number | null };

/** The main level's pack, or null below Stone. */
export async function mainTierOf(userId: number): Promise<number | null> {
  const [row] = await db
    .select({ tierOrder: userLevels.tierOrder })
    .from(userLevels)
    .where(and(eq(userLevels.userId, userId), eq(userLevels.scope, MAIN_LEVEL)));
  return row?.tierOrder ?? null;
}

/** The highest pack a player has been paid or counted for. */
async function packHigh(userId: number): Promise<number> {
  const [row] = await db
    .select({ n: raw<number | null>`max(split_part(${pointEntries.key}, ':', 2)::int)` })
    .from(pointEntries)
    .where(and(eq(pointEntries.userId, userId), like(pointEntries.key, "pack:%")));
  return row?.n ?? 0;
}

/** The reward for reaching a pack higher than any before, or null. */
export async function packGain(userId: number, before: number | null, after: number | null): Promise<Gain | null> {
  if (after == null || after <= (before ?? 0)) return null;
  if (after <= Math.max(before ?? 0, await packHigh(userId))) return null;
  return { key: "pack:" + after, amount: POINTS.pack };
}

/** The map of the day's entry for each day. */
async function dailyEntries(days: string[]): Promise<Map<string, number>> {
  const rows = await db
    .select({ day: dailyMaps.day, entryId: dailyMaps.entryId })
    .from(dailyMaps)
    .where(inArray(dailyMaps.day, days));
  const out = new Map(rows.map((r) => [r.day, r.entryId]));
  for (const day of days) {
    if (out.has(day)) continue;
    const picked = await getDailyMap(day);
    if (picked) out.set(day, picked.map.entryId);
  }
  return out;
}

/**
 * Pays a sync's plays and rewards. Every row has a key that pays once, so a
 * play seen by two syncs pays once.
 */
export async function awardPoints(userId: number, plays: PaidPlay[], gains: Gain[]): Promise<number> {
  const rows: Row[] = gains.map((g) => ({ userId, key: g.key, amount: g.amount, day: g.day ?? null, entryId: g.entryId ?? null }));
  const paying = plays.filter((p) => p.amount > 0);
  const days = [...new Set(paying.map((p) => p.day))].sort();

  if (days.length) {
    const had = await db
      .select({ key: pointEntries.key, amount: pointEntries.amount, day: pointEntries.day, entryId: pointEntries.entryId })
      .from(pointEntries)
      .where(and(eq(pointEntries.userId, userId), inArray(pointEntries.day, days)));
    const keys = new Set(had.map((r) => r.key));
    const tallies = new Map<string, DayTally>(days.map((d) => [d, emptyTally()]));
    for (const r of had) {
      if (!r.key.startsWith("play:") || !r.day || r.entryId == null) continue;
      const t = tallies.get(r.day)!;
      t.total += r.amount;
      t.perMap.set(r.entryId, (t.perMap.get(r.entryId) ?? 0) + 1);
    }

    for (const p of paying) {
      const key = "play:" + p.osuScoreId;
      if (keys.has(key)) continue;
      keys.add(key);
      const paid = takePlay(tallies.get(p.day)!, p.entryId, p.amount);
      if (paid > 0) rows.push({ userId, key, amount: paid, day: p.day, entryId: p.entryId });
    }

    const played = new Set(
      (await db
        .select({ day: pointEntries.day })
        .from(pointEntries)
        .where(and(eq(pointEntries.userId, userId), like(pointEntries.key, "day:%"))))
        .map((r) => r.day!),
    );
    const daily = await dailyEntries(days);
    for (const day of days) {
      if (!keys.has("day:" + day)) {
        rows.push({ userId, key: "day:" + day, amount: POINTS.firstOfDay, day });
        const streak = streakBonus(played, day);
        if (streak > 0) rows.push({ userId, key: "streak:" + day, amount: streak, day });
      }
      played.add(day);
      const motd = daily.get(day);
      if (!keys.has("motd:" + day) && motd != null && paying.some((p) => p.day === day && p.entryId === motd)) {
        rows.push({ userId, key: "motd:" + day, amount: POINTS.daily, day, entryId: motd });
      }
    }
  }

  if (!rows.length) return 0;
  const added = await db
    .insert(pointEntries)
    .values(rows)
    .onConflictDoNothing()
    .returning({ amount: pointEntries.amount });
  return added.reduce((s, r) => s + r.amount, 0);
}

/** A player's points. */
export async function balanceOf(userId: number): Promise<number> {
  const [row] = await db
    .select({ n: raw<number>`coalesce(sum(${pointEntries.amount}), 0)::int` })
    .from(pointEntries)
    .where(eq(pointEntries.userId, userId));
  return row?.n ?? 0;
}

export type PointLine = { reason: string; amount: number; at: Date; count: number };

/** Recent points, a day's plays together as one line. */
export async function pointsHistory(userId: number, limit = 12): Promise<PointLine[]> {
  const group = raw<string>`case when ${pointEntries.key} like 'play:%' then 'play:' || ${pointEntries.day} else ${pointEntries.key} end`;
  const rows = await db
    .select({
      key: group,
      amount: raw<number>`sum(${pointEntries.amount})::int`,
      at: raw<Date>`max(${pointEntries.createdAt})`,
      count: raw<number>`count(*)::int`,
    })
    .from(pointEntries)
    .where(and(eq(pointEntries.userId, userId), raw`${pointEntries.amount} <> 0`))
    .groupBy(group)
    .orderBy(desc(raw`max(${pointEntries.createdAt})`))
    .limit(limit);
  return rows.map((r) => ({
    reason: r.key.startsWith("play:") ? (r.count === 1 ? "Played a map" : r.count + " plays") : pointReason(r.key),
    amount: r.amount,
    at: new Date(r.at),
    count: r.count,
  }));
}

/** The items a player has bought. */
export async function ownedItems(userId: number): Promise<Set<string>> {
  const rows = await db
    .select({ key: pointEntries.key })
    .from(pointEntries)
    .where(and(eq(pointEntries.userId, userId), like(pointEntries.key, "buy:%")));
  return new Set(rows.map((r) => r.key.slice(4)));
}

/** Maps a player holds first place on. */
export async function crownCount(userId: number): Promise<number> {
  const ranked = db
    .select({
      userId: scores.userId,
      place: raw<number>`row_number() over (partition by ${scores.entryId} order by ${boardOrder})`.as("place"),
    })
    .from(scores)
    .innerJoin(users, eq(scores.userId, users.id))
    .innerJoin(entries, eq(scores.entryId, entries.id))
    .where(and(eq(scores.isHidden, false), isNull(users.bannedAt), eq(entries.isActive, true)))
    .as("ranked");
  const [row] = await db
    .select({ n: raw<number>`count(*)::int` })
    .from(ranked)
    .where(and(eq(ranked.userId, userId), eq(ranked.place, 1)));
  return row?.n ?? 0;
}

/** Whether the player reached a new pack within the last week. */
async function packUpRecently(userId: number): Promise<boolean> {
  const since = new Date(Date.now() - PACKUP_DAYS * 86_400_000);
  const [row] = await db
    .select({ id: pointEntries.id })
    .from(pointEntries)
    .where(and(
      eq(pointEntries.userId, userId),
      like(pointEntries.key, "pack:%"),
      raw`${pointEntries.amount} > 0`,
      gte(pointEntries.createdAt, since),
    ))
    .limit(1);
  return row != null;
}

export type Unlocks = Record<Earned, boolean> & { crowns: number };

/** Which earned items a player has unlocked right now. */
export async function unlocksOf(userId: number, mainTier: number | null): Promise<Unlocks> {
  const [crowns, packup] = await Promise.all([crownCount(userId), packUpRecently(userId)]);
  return {
    goat: (mainTier ?? 0) >= TIERS.length,
    crown: crowns >= CROWN_MAPS,
    packup,
    crowns,
  };
}

/** What a player wears, with earned items they no longer hold taken off. */
export function wornLook(raw: unknown, unlocks: Unlocks | null): Look {
  const look = cleanLook(raw);
  if (!unlocks) return look;
  if (!unlocks.goat && look.name === "n-goat") delete look.name;
  if (!unlocks.goat && look.banner === "goat") delete look.banner;
  if (!unlocks.crown && look.flair === "crown") delete look.flair;
  if (!unlocks.packup && look.effect === "confetti") delete look.effect;
  return look;
}

/** Everything the shop needs for one player. */
export async function shopState(userId: number) {
  const [me] = await db
    .select({ username: users.username, avatarUrl: users.avatarUrl, look: users.look })
    .from(users)
    .where(eq(users.id, userId));
  const mainTier = await mainTierOf(userId);
  const [balance, owned, unlocks, history] = await Promise.all([
    balanceOf(userId), ownedItems(userId), unlocksOf(userId, mainTier), pointsHistory(userId),
  ]);
  return {
    username: me?.username ?? "",
    avatarUrl: me?.avatarUrl ?? null,
    look: wornLook(me?.look, unlocks),
    mainTier,
    balance,
    owned,
    unlocks,
    history,
    today: dayKey(),
  };
}

/** What the avatar menu shows: the player's look, level and points. */
export async function menuState(userId: number) {
  const [[me], mainTier, points] = await Promise.all([
    db.select({ look: users.look }).from(users).where(eq(users.id, userId)),
    mainTierOf(userId),
    balanceOf(userId),
  ]);
  return { look: cleanLook(me?.look), mainTier, points };
}
