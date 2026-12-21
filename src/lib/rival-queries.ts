import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { beatmaps, entries, playHistory, rivals, scores, userLevels, users } from "@/lib/schema";
import { MAIN_LEVEL } from "@/lib/levels";
import { getEntriesByIds, onLadder, type BankRow } from "@/lib/queries";
import { compareBests, lastPass, winGoal, type Best, type Moment } from "@/lib/rivals";

/** A player's best on a listed ladder map. */
export type MapBest = Best & {
  userId: number;
  entryId: number;
  osuScoreId: number | null;
  importedAt: Date;
  tierOrder: number;
  noteCount: number | null;
};

/** The bests of some players on listed ladder maps, on `entryIds` or landed after `since` where given. */
async function bestsOf(userIds: number[], { entryIds, since }: { entryIds?: number[]; since?: Date } = {}) {
  if (!userIds.length || entryIds?.length === 0) return [];
  const rows: MapBest[] = await db
    .select({
      id: scores.id,
      userId: scores.userId,
      entryId: scores.entryId,
      osuScoreId: scores.osuScoreId,
      grade: scores.grade,
      gradeRank: scores.gradeRank,
      missCount: scores.missCount,
      accuracy: scores.accuracy,
      playedAt: scores.playedAt,
      importedAt: scores.importedAt,
      tierOrder: entries.tierOrder,
      noteCount: beatmaps.noteCount,
    })
    .from(scores)
    .innerJoin(entries, eq(scores.entryId, entries.id))
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .where(
      and(
        inArray(scores.userId, userIds),
        eq(scores.isHidden, false),
        eq(entries.isActive, true),
        onLadder,
        entryIds ? inArray(scores.entryId, entryIds) : undefined,
        since ? gt(scores.importedAt, since) : undefined,
      ),
    );
  return rows;
}

const byEntry = (bests: readonly MapBest[], userId: number) =>
  new Map(bests.filter((b) => b.userId === userId).map((b) => [b.entryId, b]));

/** The maps two players both have a result on, split by who leads, and the ones only the second has. */
export function splitMaps(mine: ReadonlyMap<number, MapBest>, theirs: ReadonlyMap<number, MapBest>) {
  const ahead: Array<{ mine: MapBest; theirs: MapBest }> = [];
  const behind: Array<{ mine: MapBest; theirs: MapBest }> = [];
  const only: MapBest[] = [];
  for (const [entryId, t] of theirs) {
    const m = mine.get(entryId);
    if (!m) only.push(t);
    else (compareBests(m, t) < 0 ? ahead : behind).push({ mine: m, theirs: t });
  }
  return { ahead, behind, only };
}

/** The player's rivals who aren't banned, with when each was added. */
const rivalsOf = (userId: number) =>
  db
    .select({ id: rivals.rivalId, addedAt: rivals.createdAt })
    .from(rivals)
    .innerJoin(users, eq(users.id, rivals.rivalId))
    .where(and(eq(rivals.userId, userId), isNull(users.bannedAt)));

export type Pass = { rivalId: number; mine: MapBest; theirs: MapBest; pass: Moment };

/** The maps a rival took off the player and still leads, newest first. */
async function passesOn(userId: number, rivalIds: number[], bests: readonly MapBest[]): Promise<Pass[]> {
  const mine = byEntry(bests, userId);
  const behind = rivalIds.flatMap((rivalId) =>
    splitMaps(mine, byEntry(bests, rivalId)).behind.map((p) => ({ rivalId, ...p })),
  );
  if (!behind.length) return [];

  const plays = await db
    .select()
    .from(playHistory)
    .where(
      and(
        eq(playHistory.passed, true),
        inArray(playHistory.userId, [userId, ...new Set(behind.map((b) => b.rivalId))]),
        inArray(playHistory.entryId, [...new Set(behind.map((b) => b.mine.entryId))]),
      ),
    );
  const earlier = new Map<string, typeof plays>();
  for (const p of plays) {
    const key = p.userId + ":" + p.entryId;
    earlier.set(key, [...(earlier.get(key) ?? []), p]);
  }
  /** Every known result of a player on a map, their best included once. */
  const moments = (b: MapBest): Moment[] => [
    ...(earlier.get(b.userId + ":" + b.entryId) ?? []).flatMap((p) =>
      p.gradeRank == null || p.osuScoreId === b.osuScoreId
        ? []
        : [{ gradeRank: p.gradeRank, missCount: p.missCount, accuracy: p.accuracy, at: p.playedAt, landed: p.playedAt }],
    ),
    { ...b, at: b.playedAt ?? b.importedAt, landed: b.importedAt },
  ];

  return behind
    .flatMap((b) => {
      const pass = lastPass(moments(b.mine), moments(b.theirs));
      return pass ? [{ ...b, pass }] : [];
    })
    .sort((a, b) => b.pass.at.getTime() - a.pass.at.getTime());
}

/** How many maps rivals passed the player on since the rivals page was last open, or since they were added. */
export async function countNewPasses(userId: number): Promise<number> {
  const [mine, [me]] = await Promise.all([
    rivalsOf(userId),
    db.select({ seenAt: users.rivalsSeenAt }).from(users).where(eq(users.id, userId)),
  ]);
  if (!mine.length) return 0;
  const from = new Map(
    mine.map((r) => [r.id, me?.seenAt && me.seenAt > r.addedAt ? me.seenAt : r.addedAt]),
  );
  const ids = [...from.keys()];
  const since = new Date(Math.min(...[...from.values()].map((d) => d.getTime())));
  const theirs = await bestsOf(ids, { since });
  if (!theirs.length) return 0;
  const own = await bestsOf([userId], { entryIds: [...new Set(theirs.map((t) => t.entryId))] });
  const passes = await passesOn(userId, ids, [...own, ...theirs]);
  return new Set(
    passes.filter((p) => p.pass.landed > from.get(p.rivalId)!).map((p) => p.mine.entryId),
  ).size;
}

const player = {
  userId: users.id,
  osuUserId: users.osuUserId,
  username: users.username,
  avatarUrl: users.avatarUrl,
  countryCode: users.countryCode,
  look: users.look,
};

/** Everything the rivals page shows: the standings, and the maps to win back. */
export async function getRivalsPage(userId: number, cards = 6) {
  const ids = (await rivalsOf(userId)).map((r) => r.id);
  const [players, bests] = await Promise.all([
    db
      .select({ ...player, exp: userLevels.exp, tierOrder: userLevels.tierOrder, progress: userLevels.progress })
      .from(users)
      .leftJoin(userLevels, and(eq(userLevels.userId, users.id), eq(userLevels.scope, MAIN_LEVEL)))
      .where(inArray(users.id, [userId, ...ids])),
    ids.length ? bestsOf([userId, ...ids]) : [],
  ]);
  const own = byEntry(bests, userId);
  const standings = players
    .map((p) => {
      const { ahead, behind } = splitMaps(own, byEntry(bests, p.userId));
      return { ...p, exp: p.exp ?? 0, ahead: ahead.length, behind: behind.length };
    })
    .sort((a, b) => b.exp - a.exp || a.userId - b.userId);

  // One card a map, for whoever passed the player last. A 100% can't be won back.
  const seen = new Set<number>();
  const passes = (await passesOn(userId, ids, bests))
    .filter((p) => !seen.has(p.mine.entryId) && seen.add(p.mine.entryId))
    .filter((p) => winGoal(p.theirs, p.mine) != null);
  const shown = passes.slice(0, cards);
  const maps = await mapsById(shown.map((p) => p.mine.entryId));
  const who = new Map(players.map((p) => [p.userId, p]));
  return {
    standings,
    lost: passes.length,
    winBack: shown.flatMap((p) => {
      const map = maps.get(p.mine.entryId), rival = who.get(p.rivalId);
      return map && rival ? [{ ...p, map, rival }] : [];
    }),
  };
}

async function mapsById(ids: number[]): Promise<Map<number, BankRow>> {
  if (!ids.length) return new Map();
  return new Map((await getEntriesByIds(ids)).map((m) => [m.entryId, m]));
}

/** Two players side by side, or null when the other isn't on the site. */
export async function getComparison(userId: number, osuUserId: number) {
  if (!Number.isSafeInteger(osuUserId) || osuUserId <= 0) return null;
  const [them] = await db
    .select(player)
    .from(users)
    .where(and(eq(users.osuUserId, osuUserId), isNull(users.bannedAt)));
  if (!them) return null;

  const both = [userId, them.userId];
  const [[me], levels, bests, [added]] = await Promise.all([
    db.select(player).from(users).where(eq(users.id, userId)),
    db.select().from(userLevels).where(inArray(userLevels.userId, both)),
    bestsOf(both),
    db
      .select({ id: rivals.rivalId })
      .from(rivals)
      .where(and(eq(rivals.userId, userId), eq(rivals.rivalId, them.userId))),
  ]);
  if (!me) return null;
  const split = splitMaps(byEntry(bests, userId), byEntry(bests, them.userId));
  const maps = await mapsById(bests.filter((b) => b.userId === them.userId).map((b) => b.entryId));
  return {
    me,
    them,
    myLevels: levels.filter((l) => l.userId === userId),
    theirLevels: levels.filter((l) => l.userId === them.userId),
    isRival: added != null,
    ...split,
    maps,
  };
}
