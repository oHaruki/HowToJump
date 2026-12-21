import { and, asc, eq, inArray, isNull, lt, ne, notInArray, or, sql as raw } from "drizzle-orm";
import { db, sql } from "@/lib/db";
import {
  beatmaps, deletedScores, entries, levelChanges, levelHistory, playHistory, scores, siteConfig, syncRuns,
  userLevels, userTierProgress, users,
} from "@/lib/schema";
import { MAIN_LEVEL, categoryLevels, levelRules, mainLevel, playExp, totalExp } from "@/lib/levels";
import { levelsMoved, snapshotOf } from "@/lib/progress";
import type { ChangeCause } from "@/lib/changes";
import {
  fetchPlayCounts, fetchRecentPlays, fetchScore, toPlay, type OsuScore, type PlayFacts,
} from "@/lib/osu/client";
import { compareResults, gradeFor, gradeRank, GRADE_RULES } from "@/lib/grading";
import { modsText, normalizeMod } from "@/lib/mods";
import { announceDaily, announceRecords, announceScores, type RecordTaken } from "@/lib/discord";
import { getEntryLeader, getTopRanked, isDeletedScore, onLadder } from "@/lib/queries";
import { planPass, type SyncReason } from "@/lib/osu/plan";
import { backfillProblem, type ScoreRef } from "@/lib/osu/backfill";
import { dayKey } from "@/lib/daily";
import { POINTS, playPoints } from "@/lib/points";
import { awardPoints, mainTierOf, packGain, type Gain, type PaidPlay } from "@/lib/wallet";

/**
 * Pulls a player's recent plays and keeps anything landing on a bank entry.
 * The mods have to match: an entry is a beatmap under one specific mod.
 */

export type ImportedScore = {
  entryId: number;
  grade: string;
  missCount: number;
  accuracy: number | null;
};

export type SyncResult = {
  playsSeen: number;
  playsMatched: number;
  scoresImported: number;
  /** What was kept, so a button or a bot can say which maps moved. */
  imported: ImportedScore[];
  /** First places this sync took, overall and on a map. */
  records: RecordTaken[];
  /** Newest play in the fetch, fails included. */
  latestPlayAt: Date | null;
  error?: string;
};

/** Everyone is swept at least this often, whatever their play count says. */
export const BACKSTOP_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** How long a player waits between syncs they ask for themselves. */
export const MANUAL_SYNC_COOLDOWN_MS = 30 * 1000;

/** Seconds until a player may ask for another sync, 0 when they may now. */
export function cooldownLeft(lastSyncedAt: Date | null, now = Date.now()): number {
  if (!lastSyncedAt) return 0;
  const left = MANUAL_SYNC_COOLDOWN_MS - (now - lastSyncedAt.getTime());
  return left > 0 ? Math.ceil(left / 1000) : 0;
}

type EntryRow = { id: number; mod: string; osuBeatmapId: number; tierOrder: number };

async function entryIndex(): Promise<Map<string, EntryRow>> {
  const rows = await db
    .select({
      id: entries.id,
      mod: entries.mod,
      tierOrder: entries.tierOrder,
      osuBeatmapId: beatmaps.osuBeatmapId,
    })
    .from(entries)
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .where(eq(entries.isActive, true));

  const map = new Map<string, EntryRow>();
  for (const r of rows) {
    map.set(r.osuBeatmapId + "|" + normalizeMod(r.mod), r as EntryRow);
  }
  return map;
}

/** Adds plays to the history, leaving out refused ones and any an admin deleted. */
async function recordPlays(
  userId: number,
  plays: Array<{ entryId: number; play: PlayFacts }>,
): Promise<void> {
  const rows = plays.flatMap(({ entryId, play }) => {
    if (play.osuScoreId == null || !play.playedAt || play.refused) return [];
    const grade = play.passed ? gradeFor(play, GRADE_RULES) : null;
    return [{
      osuScoreId: play.osuScoreId,
      userId,
      entryId,
      passed: play.passed,
      completion: play.completion,
      missCount: play.missCount,
      accuracy: play.accuracy,
      maxCombo: play.maxCombo,
      isFc: play.isFc,
      isPerfect: play.isPerfect,
      mods: play.mods,
      grade,
      gradeRank: grade ? gradeRank(grade, GRADE_RULES) : null,
      playedAt: play.playedAt,
    }];
  });
  if (!rows.length) return;
  const deleted = new Set(
    (await db
      .select({ id: deletedScores.osuScoreId })
      .from(deletedScores)
      .where(inArray(deletedScores.osuScoreId, rows.map((r) => r.osuScoreId))))
      .map((r) => r.id),
  );
  const kept = rows.filter((r) => !deleted.has(r.osuScoreId));
  if (kept.length) await db.insert(playHistory).values(kept).onConflictDoNothing();
}

/**
 * Writes one play if it beats what the player already has on that entry,
 * and never one an admin deleted or one played with a refused mod. Returns
 * the grade when something was actually written, and what the player had.
 */
async function upsertScore(
  userId: number,
  entry: EntryRow,
  play: PlayFacts,
): Promise<{ grade: string; had: boolean; hadFc: boolean } | null> {
  if (play.refused || (await isDeletedScore(play.osuScoreId))) return null;
  const grade = gradeFor(
    { missCount: play.missCount, isFc: play.isFc, isPerfect: play.isPerfect },
    GRADE_RULES,
  );
  const rank = gradeRank(grade, GRADE_RULES);

  const existing = await db.query.scores.findFirst({
    where: and(eq(scores.userId, userId), eq(scores.entryId, entry.id)),
  });

  const values = {
    userId,
    entryId: entry.id,
    osuScoreId: play.osuScoreId,
    missCount: play.missCount,
    accuracy: play.accuracy,
    maxCombo: play.maxCombo,
    isFc: play.isFc,
    isPerfect: play.isPerfect,
    mods: play.mods,
    grade,
    gradeRank: rank,
    source: "osu_api" as const,
    playedAt: play.playedAt,
    // New or improved, this is when it landed, which the profile marks.
    importedAt: new Date(),
  };

  if (!existing) {
    await db.insert(scores).values(values).onConflictDoNothing();
    return { grade, had: false, hadFc: false };
  }

  // Keep the better result: grade, then misses, then accuracy.
  const candidate = { gradeRank: rank, missCount: play.missCount, accuracy: play.accuracy };
  if (compareResults(candidate, existing) >= 0) return null;

  await db.update(scores).set(values).where(eq(scores.id, existing.id));
  return { grade, had: true, hadFc: existing.isFc };
}

/**
 * Keeps a play if it beats what the player has on its entry, with the map's
 * first place when it takes it.
 */
async function keepPlay(
  userId: number,
  entry: EntryRow,
  play: PlayFacts,
): Promise<{ imported: ImportedScore; record: RecordTaken | null; had: boolean; hadFc: boolean } | null> {
  // Read before the write, so the place the score took is the one it took.
  const held = await getEntryLeader(entry.id);
  const written = await upsertScore(userId, entry, play);
  if (!written) return null;
  const { grade, had, hadFc } = written;

  const imported = {
    entryId: entry.id, grade, missCount: play.missCount, accuracy: play.accuracy,
  };
  const took = held?.userId !== userId && (await getEntryLeader(entry.id))?.userId === userId;
  return {
    imported,
    record: took ? { kind: "map", ...imported, previous: held?.username ?? null } : null,
    had,
    hadFc,
  };
}

/** Recomputes a player's levels, with the overall first place when they take it. */
async function refreshWithTop(userId: number): Promise<RecordTaken | null> {
  const before = await getTopRanked(MAIN_LEVEL);
  await refreshProgress(userId);
  if (before?.userId === userId) return null;
  const after = await getTopRanked(MAIN_LEVEL);
  if (after?.userId !== userId) return null;
  return {
    kind: "overall",
    exp: after.exp,
    tierOrder: after.tierOrder,
    progress: after.progress,
    previous: before?.username ?? null,
  };
}

/**
 * Recomputes the per pack rollup and the skill levels a profile reads, from
 * visible scores on listed ladder entries valued at the entry's current
 * pack. Special packs count toward neither. With a `cause`, a move in the
 * player's levels is logged to level_changes.
 */
export async function refreshProgress(userId: number, cause?: ChangeCause): Promise<void> {
  const before = cause
    ? snapshotOf(await db.select().from(userLevels).where(eq(userLevels.userId, userId)))
    : null;

  const counted = and(
    eq(scores.userId, userId),
    eq(scores.isHidden, false),
    eq(entries.isActive, true),
    onLadder,
  );

  const totals = await db
    .select({ tierOrder: entries.tierOrder, total: raw<number>`count(*)::int` })
    .from(entries)
    .where(and(eq(entries.isActive, true), onLadder))
    .groupBy(entries.tierOrder);

  const cleared = await db
    .select({
      tierOrder: entries.tierOrder,
      done: raw<number>`count(*)::int`,
      best: raw<number>`min(${scores.gradeRank})::int`,
    })
    .from(scores)
    .innerJoin(entries, eq(scores.entryId, entries.id))
    .where(counted)
    .groupBy(entries.tierOrder);

  const doneBy = new Map(cleared.map((c) => [c.tierOrder, c]));

  await db.delete(userTierProgress).where(eq(userTierProgress.userId, userId));
  if (totals.length) {
    await db.insert(userTierProgress).values(
      totals.map((t) => {
        const c = doneBy.get(t.tierOrder);
        return {
          userId,
          tierOrder: t.tierOrder,
          entriesTotal: t.total,
          entriesCleared: c?.done ?? 0,
          bestGradeRank: c?.best ?? null,
          updatedAt: new Date(),
        };
      }),
    );
  }

  // Every score of the player, to store each one's EXP.
  const all = await db
    .select({
      id: scores.id,
      tierOrder: entries.tierOrder,
      categories: entries.categories,
      grade: scores.grade,
      missCount: scores.missCount,
      noteCount: beatmaps.noteCount,
      accuracy: scores.accuracy,
      stored: scores.exp,
      isHidden: scores.isHidden,
      isActive: entries.isActive,
      packId: entries.packId,
    })
    .from(scores)
    .innerJoin(entries, eq(scores.entryId, entries.id))
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .where(eq(scores.userId, userId));
  const plays = all.filter((p) => !p.isHidden && p.isActive && p.packId == null);

  const stale = all.flatMap((p) => {
    const exp = playExp(p.tierOrder, p.grade, p.missCount, p.noteCount, p.accuracy);
    return exp === p.stored ? [] : [raw`(${p.id}::int, ${exp}::float8)`];
  });
  if (stale.length) {
    await db.execute(raw`
      update ${scores} set exp = v.exp
      from (values ${raw.join(stale, raw`, `)}) as v(id, exp)
      where ${scores.id} = v.id`);
  }

  const byCategory = categoryLevels(plays);
  const levels = [
    ...Object.entries(byCategory).map(([scope, level]) => ({ scope, ...level })),
    { scope: MAIN_LEVEL, ...mainLevel(Object.values(byCategory), totalExp(plays)) },
  ];
  const now = new Date();
  const rows = levels.map((l) => ({
    userId,
    scope: l.scope,
    exp: Math.round(l.exp),
    tierOrder: l.tierOrder,
    progress: l.progress,
    updatedAt: now,
  }));

  // Upserted rather than cleared and refilled, so the worker and a Sync now
  // landing on the same player at once cannot trip over each other's rows.
  await db
    .insert(userLevels)
    .values(rows)
    .onConflictDoUpdate({
      target: [userLevels.userId, userLevels.scope],
      set: {
        exp: raw`excluded.exp`,
        tierOrder: raw`excluded.tier_order`,
        progress: raw`excluded.progress`,
        updatedAt: raw`excluded.updated_at`,
      },
    });
  const day = dayKey(now);
  await db
    .insert(levelHistory)
    .values(rows.map(({ updatedAt: _, ...r }) => ({ ...r, day })))
    .onConflictDoUpdate({
      target: [levelHistory.userId, levelHistory.scope, levelHistory.day],
      set: {
        exp: raw`excluded.exp`,
        tierOrder: raw`excluded.tier_order`,
        progress: raw`excluded.progress`,
      },
    });
  // A category the grading team has since dropped leaves a row behind.
  await db
    .delete(userLevels)
    .where(
      and(
        eq(userLevels.userId, userId),
        notInArray(userLevels.scope, levels.map((l) => l.scope)),
      ),
    );

  const after = snapshotOf(rows);
  if (cause && before && levelsMoved(before, after)) {
    await db.insert(levelChanges).values({
      userId,
      entryId: cause.entryId ?? null,
      kind: cause.kind,
      detail: cause.detail ?? null,
      before,
      after,
    });
  }
}

/** Recomputes everyone holding a score on an entry. For re-judging or pulling it. */
export async function refreshEntryPlayers(entryId: number, cause?: ChangeCause): Promise<number> {
  const players = await db
    .selectDistinct({ userId: scores.userId })
    .from(scores)
    .where(eq(scores.entryId, entryId));
  for (const p of players) await refreshProgress(p.userId, cause);
  return players.length;
}

/** Moves history plays under other mods than their entry's to the entry that has them, or deletes them. */
async function clearOffModPlays(entryId?: number): Promise<void> {
  const rows = await db
    .selectDistinct({
      entryId: playHistory.entryId,
      mods: playHistory.mods,
      beatmapId: entries.beatmapId,
      entryMod: entries.mod,
    })
    .from(playHistory)
    .innerJoin(entries, eq(playHistory.entryId, entries.id))
    .where(and(
      ne(playHistory.mods, entries.mod),
      entryId == null ? undefined : eq(playHistory.entryId, entryId),
    ));
  for (const r of rows) {
    const mods = normalizeMod(r.mods);
    if (mods === normalizeMod(r.entryMod)) continue;
    const [home] = await db
      .select({ id: entries.id })
      .from(entries)
      .where(and(eq(entries.beatmapId, r.beatmapId), eq(entries.mod, mods)));
    const those = and(eq(playHistory.entryId, r.entryId), eq(playHistory.mods, r.mods));
    if (home) await db.update(playHistory).set({ entryId: home.id }).where(those);
    else await db.delete(playHistory).where(those);
  }
}

/** A score taken off an entry under other mods, and the entry it moved to, if any. */
export type ClearedScore = {
  userId: number;
  osuScoreId: number | null;
  mods: string;
  movedTo: number | null;
};

/**
 * Takes every score played under other mods than its entry's off that
 * entry. It moves to the same map's entry under its own mods, the player
 * keeping their better result there, or is deleted when there is none.
 * Only the given entry's scores, or every entry's when none is given. The
 * play history moves the same way. The players in the result still need
 * their levels recomputed.
 */
export async function clearOffModScores(entryId?: number): Promise<ClearedScore[]> {
  await clearOffModPlays(entryId);
  const rows = await db
    .select({
      id: scores.id,
      userId: scores.userId,
      osuScoreId: scores.osuScoreId,
      mods: scores.mods,
      gradeRank: scores.gradeRank,
      missCount: scores.missCount,
      accuracy: scores.accuracy,
      beatmapId: entries.beatmapId,
      entryMod: entries.mod,
    })
    .from(scores)
    .innerJoin(entries, eq(scores.entryId, entries.id))
    .where(and(
      ne(scores.mods, entries.mod),
      entryId == null ? undefined : eq(scores.entryId, entryId),
    ));

  const cleared: ClearedScore[] = [];
  for (const score of rows) {
    // Normalized on both sides, so a score kept as HDHR still counts as HR.
    const mods = normalizeMod(score.mods);
    if (mods === normalizeMod(score.entryMod)) continue;

    const [home] = await db
      .select({ id: entries.id })
      .from(entries)
      .where(and(eq(entries.beatmapId, score.beatmapId), eq(entries.mod, mods)));
    const [held] = home
      ? await db
          .select()
          .from(scores)
          .where(and(eq(scores.userId, score.userId), eq(scores.entryId, home.id)))
      : [];
    // The same comparison the sync makes: grade, then misses, then accuracy.
    const movedTo = home && !(held && compareResults(score, held) >= 0) ? home.id : null;
    if (movedTo == null) {
      await db.delete(scores).where(eq(scores.id, score.id));
    } else {
      if (held) await db.delete(scores).where(eq(scores.id, held.id));
      await db.update(scores).set({ entryId: movedTo }).where(eq(scores.id, score.id));
    }
    cleared.push({ userId: score.userId, osuScoreId: score.osuScoreId, mods, movedTo });
  }
  return cleared;
}

/** Where the rules the stored levels were computed under are kept. */
const LEVEL_RULES_KEY = "level_rules";

/**
 * Recomputes everyone's rollups when this build's level rules differ from
 * the stored ones, then records the new rules. `force` is for
 * npm run levels:rebuild.
 */
export async function rebuildLevelsIfRulesChanged(
  force = false,
): Promise<{ rebuilt: boolean; players: number }> {
  const rules = levelRules();
  const [stored] = await db
    .select({ value: siteConfig.value })
    .from(siteConfig)
    .where(eq(siteConfig.key, LEVEL_RULES_KEY));
  if (!force && stored?.value === rules) return { rebuilt: false, players: 0 };

  const kind = stored?.value === rules ? "recheck" : "rules";
  const players = await db.selectDistinct({ userId: scores.userId }).from(scores);
  for (const p of players) await refreshProgress(p.userId, { kind });

  await db
    .insert(siteConfig)
    .values({ key: LEVEL_RULES_KEY, value: rules })
    .onConflictDoUpdate({
      target: siteConfig.key,
      set: { value: rules, updatedAt: new Date() },
    });
  return { rebuilt: true, players: players.length };
}

/**
 * One sweep for one player. `accessToken` is their osu! token when we have
 * it; without one the app token still reads public recent plays.
 */
export async function syncUser(
  userId: number,
  osuUserId: number,
  accessToken?: string,
): Promise<SyncResult> {
  const [run] = await db
    .insert(syncRuns)
    .values({ userId, startedAt: new Date() })
    .returning({ id: syncRuns.id });

  const result: SyncResult = {
    playsSeen: 0,
    playsMatched: 0,
    scoresImported: 0,
    imported: [],
    records: [],
    latestPlayAt: null,
  };

  try {
    const index = await entryIndex();
    const plays: PlayFacts[] = await fetchRecentPlays(osuUserId, accessToken);

    result.playsSeen = plays.length;
    let latest: Date | null = null;
    const paid: PaidPlay[] = [];
    const gains: Gain[] = [];
    const seen: Array<{ entryId: number; play: PlayFacts }> = [];

    // Oldest first, so the day's caps fill in the order the plays were made.
    const byTime = [...plays].sort(
      (a, b) => (a.playedAt?.getTime() ?? 0) - (b.playedAt?.getTime() ?? 0),
    );
    for (const play of byTime) {
      // Fails count too: they tell the next pass whether a new play arrived.
      if (play.playedAt && (!latest || play.playedAt > latest)) latest = play.playedAt;
      const entry = index.get(play.osuBeatmapId + "|" + play.mods);
      if (entry) seen.push({ entryId: entry.id, play });
      if (entry && play.osuScoreId != null && play.playedAt && !play.refused) {
        paid.push({
          osuScoreId: play.osuScoreId,
          entryId: entry.id,
          day: dayKey(play.playedAt),
          amount: playPoints(play),
        });
      }
      if (!play.passed || !entry) continue;
      result.playsMatched += 1;

      const kept = await keepPlay(userId, entry, play);
      if (!kept) continue;
      result.scoresImported += 1;
      result.imported.push(kept.imported);
      if (kept.record) result.records.push(kept.record);
      if (!kept.had) gains.push({ key: "clear:" + entry.id, amount: POINTS.clear, entryId: entry.id });
      else if (play.osuScoreId != null) {
        gains.push({ key: "best:" + play.osuScoreId, amount: POINTS.best, entryId: entry.id });
      }
      if (play.isFc && !kept.hadFc) gains.push({ key: "fc:" + entry.id, amount: POINTS.fc, entryId: entry.id });
    }
    result.latestPlayAt = latest;

    try {
      await recordPlays(userId, seen);
    } catch (e) {
      console.warn("Plays not recorded for user " + userId + ": " + (e instanceof Error ? e.message : e));
    }

    if (result.scoresImported > 0) {
      const before = await mainTierOf(userId);
      const top = await refreshWithTop(userId);
      if (top) result.records.push(top);
      const pack = await packGain(userId, before, await mainTierOf(userId));
      if (pack) gains.push(pack);
    }

    try {
      await awardPoints(userId, paid, gains);
    } catch (e) {
      console.warn("Points not paid for user " + userId + ": " + (e instanceof Error ? e.message : e));
    }

    await db
      .update(users)
      .set({ lastSyncedAt: new Date(), lastPlayedAt: latest ?? undefined })
      .where(eq(users.id, userId));

    await db
      .update(syncRuns)
      .set({
        finishedAt: new Date(),
        playsSeen: result.playsSeen,
        playsMatched: result.playsMatched,
        scoresImported: result.scoresImported,
      })
      .where(eq(syncRuns.id, run.id));

    if (result.imported.length) await announceScores(userId, result.imported);
    if (result.records.length) await announceRecords(userId, result.records);

    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    result.error = message;
    await db
      .update(syncRuns)
      .set({ finishedAt: new Date(), error: message })
      .where(eq(syncRuns.id, run.id));
    return result;
  }
}

/* --------------------------------------------------------- one score by link */

export type BackfillResult =
  | { ok: true; imported: ImportedScore; improved: boolean }
  | { ok: false; error: string };

/**
 * Adds one of the player's own scores by its osu! ID. It is kept like a
 * synced play: their pass, on a listed entry, under that entry's mods.
 */
export async function backfillScore(
  userId: number,
  osuUserId: number,
  ref: ScoreRef,
): Promise<BackfillResult> {
  const [me] = await db
    .select({ syncEnabled: users.syncEnabled, bannedAt: users.bannedAt })
    .from(users)
    .where(eq(users.id, userId));
  if (!me || !me.syncEnabled || me.bannedAt) {
    return { ok: false, error: "Your scores aren't being tracked, so none can be added." };
  }

  let score: OsuScore | null;
  try {
    score = await fetchScore(ref);
  } catch {
    return { ok: false, error: "osu! didn't answer. Try again in a minute." };
  }
  if (!score) return { ok: false, error: "osu! has no score with that ID." };
  const problem = backfillProblem(score, osuUserId);
  if (problem) return { ok: false, error: problem };

  const play = toPlay(score);
  if (await isDeletedScore(play.osuScoreId)) {
    return { ok: false, error: "An admin deleted that score, so it can't be added back." };
  }
  const banked = await db
    .select({
      id: entries.id,
      mod: entries.mod,
      tierOrder: entries.tierOrder,
      osuBeatmapId: beatmaps.osuBeatmapId,
    })
    .from(entries)
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .where(and(eq(beatmaps.osuBeatmapId, play.osuBeatmapId), eq(entries.isActive, true)));
  if (!banked.length) return { ok: false, error: "That map isn't in the bank." };
  const entry = banked.find((e) => normalizeMod(e.mod) === play.mods);
  if (!entry) {
    return {
      ok: false,
      error:
        "That map is in the bank as " + modsText(banked.map((e) => normalizeMod(e.mod))) +
        ", but this score is " + modsText([play.mods]) + ".",
    };
  }

  await recordPlays(userId, [{ entryId: entry.id, play }]);
  const had = await db.query.scores.findFirst({
    where: and(eq(scores.userId, userId), eq(scores.entryId, entry.id)),
    columns: { id: true },
  });
  const kept = await keepPlay(userId, entry, play);
  if (!kept) return { ok: false, error: "Your score on this map is already as good or better." };

  const top = await refreshWithTop(userId);
  const records = [kept.record, top].filter((r): r is RecordTaken => r != null);
  if (records.length) await announceRecords(userId, records);
  return { ok: true, imported: kept.imported, improved: had != null };
}

/* ------------------------------------------------------------ the pass */

/** Most players a pass reads play counts for: ten requests' worth. */
const PLAY_COUNT_BATCH = 500;

/** Most syncs in one pass, which together with the counts fits osu!'s minute. */
const MAX_SYNCS_PER_PASS = 40;

/** How many more passes look for a play whose count rose before it showed up. */
const MAX_RETRIES = 3;

/** Arbitrary key for the advisory lock that keeps passes from overlapping. */
const PASS_LOCK_KEY = 20260918;

/** How long a sync run's row is kept. */
const SYNC_RUNS_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/* Players whose count rose before the play reached recent plays, against
   retries used. In memory; the daily sweep is the backstop. */
const retrying = new Map<number, number>();

export type PassResult = {
  /** True when another pass held the lock, so this one did nothing. */
  skipped: boolean;
  /** Players whose play count was read. */
  checked: number;
  results: Array<{ username: string; reason: SyncReason } & SyncResult>;
};

/**
 * One pass of the worker, called every minute. Reads play counts fifty
 * players to a request and fetches recent plays only where the count rose;
 * anyone not synced in a day is swept anyway. Sync runs older than
 * SYNC_RUNS_KEPT_MS are deleted.
 *
 * Holds a transaction scoped advisory lock, so a pass outlasting the minute
 * makes the next one return at once.
 */
export async function syncDueUsers(maxSyncs = MAX_SYNCS_PER_PASS): Promise<PassResult> {
  const outcome = await sql.begin(async (tx) => {
    const [lock] = await tx`select pg_try_advisory_xact_lock(${PASS_LOCK_KEY}) as locked`;
    if (!lock?.locked) return null;
    return runPass(maxSyncs);
  });
  return (outcome as PassResult | null) ?? { skipped: true, checked: 0, results: [] };
}

async function runPass(maxSyncs: number): Promise<PassResult> {
  await db.delete(syncRuns).where(lt(syncRuns.startedAt, new Date(Date.now() - SYNC_RUNS_KEPT_MS)));

  const tracked = and(eq(users.syncEnabled, true), isNull(users.bannedAt));

  const candidates = await db
    .select({ id: users.id, osuUserId: users.osuUserId, osuPlayCount: users.osuPlayCount })
    .from(users)
    .where(tracked)
    .orderBy(raw`${users.playCountCheckedAt} asc nulls first`, asc(users.id))
    .limit(PLAY_COUNT_BATCH);

  const counts = await fetchPlayCounts(candidates.map((c) => c.osuUserId));

  if (candidates.length) {
    await db
      .update(users)
      .set({ playCountCheckedAt: new Date() })
      .where(inArray(users.id, candidates.map((c) => c.id)));
  }
  for (const c of candidates) {
    const n = counts.get(c.osuUserId);
    if (n != null && n !== c.osuPlayCount) {
      await db.update(users).set({ osuPlayCount: n }).where(eq(users.id, c.id));
    }
  }

  const overdue = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        tracked,
        or(
          isNull(users.lastSyncedAt),
          lt(users.lastSyncedAt, new Date(Date.now() - BACKSTOP_INTERVAL_MS)),
        ),
      ),
    )
    .orderBy(raw`${users.lastSyncedAt} asc nulls first`)
    .limit(maxSyncs);

  const plan = planPass({
    readings: candidates.map((c) => ({
      userId: c.id,
      stored: c.osuPlayCount,
      fetched: counts.get(c.osuUserId),
    })),
    retrying: Array.from(retrying.keys()),
    overdue: overdue.map((o) => o.id),
    max: maxSyncs,
  });
  for (const id of plan.deferred) if (!retrying.has(id)) retrying.set(id, 0);

  const rows = plan.now.length
    ? await db
        .select({
          id: users.id,
          osuUserId: users.osuUserId,
          username: users.username,
          lastPlayedAt: users.lastPlayedAt,
        })
        .from(users)
        .where(and(tracked, inArray(users.id, plan.now.map((d) => d.userId))))
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));

  const results: PassResult["results"] = [];
  for (const due of plan.now) {
    const u = byId.get(due.userId);
    if (!u) {
      // Banned or opted out since the play was seen.
      retrying.delete(due.userId);
      continue;
    }
    const r = await syncUser(u.id, u.osuUserId);
    results.push({ username: u.username, reason: due.reason, ...r });
    if (due.reason === "backstop") continue;

    const arrived =
      r.latestPlayAt != null && (u.lastPlayedAt == null || r.latestPlayAt > u.lastPlayedAt);
    if (arrived) {
      retrying.delete(u.id);
    } else if (due.reason === "played") {
      retrying.set(u.id, 0);
    } else {
      const used = (retrying.get(u.id) ?? 0) + 1;
      if (used >= MAX_RETRIES) retrying.delete(u.id);
      else retrying.set(u.id, used);
    }
  }

  await announceDaily();
  return { skipped: false, checked: candidates.length, results };
}
