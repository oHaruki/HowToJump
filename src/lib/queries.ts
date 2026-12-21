import {
  and, arrayContained, arrayOverlaps, asc, desc, eq, gt, gte, ilike, inArray, isNull, lt, not,
  notInArray, or, sql as raw, type SQL,
} from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  beatmaps, dailyMaps, deletedScores, entries, entryVotes, levelChanges, levelHistory, packs,
  playHistory, roles, scores, siteConfig, spotlights, stayVotes, suggestions, userLevels, users,
} from "@/lib/schema";
import { DAILY_GAP, addDays, dayKey, pickDaily, type DailyCandidate } from "@/lib/daily";
import { HISTORY_KEY, type RankDay } from "@/lib/history";
import { pickMaps, targetStars, type Target } from "@/lib/recommend";
import { findGains, pickGains, type Gain } from "@/lib/gains";
import { secondsToDrain } from "@/lib/import/parse";
import {
  BUILT_IN_ROLES, PLAYER, customRoleId, customRoleKey, isPermission, orderRoles, type RoleView,
} from "@/lib/roles";
import { MAIN_LEVEL } from "@/lib/levels";
import { packMoves, readSnapshot, snapshotOf } from "@/lib/progress";
import { changeText, type ChangeDetail, type ChangeKind, type ChangeView } from "@/lib/changes";
import { packStandings, type PackStanding, type SpecialPack } from "@/lib/packs";
import { MODS } from "@/lib/mods";
import {
  CATEGORIES, LENGTHS, SPEEDS, categoryKeys, normalizeCategories, normalizeCategory, orderByScale,
} from "@/lib/tiers";
import type { PackVote, StayTally, VoteTally } from "@/lib/votes";

/** On the ladder rather than in a special pack. */
export const onLadder = isNull(entries.packId);

/** A special pack as a row carries it, null for a ladder entry. Needs packs left joined. */
const packSelection = { id: packs.id, name: packs.name, color: packs.color };

/** One row of the map bank, flattened for display. */
export type BankRow = {
  entryId: number;
  osuBeatmapId: number;
  osuBeatmapsetId: number | null;
  title: string | null;
  version: string | null;
  mapper: string | null;
  listUrl: string | null;
  cardUrl: string | null;
  mod: string;
  tierOrder: number;
  /** The special pack a map sits in, off the ladder. */
  pack: SpecialPack | null;
  /** Every skill the map is judged on, in the scale's order. */
  categories: string[];
  lengthBucket: string | null;
  speedBucket: string | null;
  stars: number | null;
  bpm: number | null;
  drainSeconds: number | null;
  drain: string;
  cs: number | null;
  ar: number | null;
  od: number | null;
  judgedByName: string | null;
  /** False once staff take an entry off the ladder. Staff surfaces only. */
  isActive: boolean;
  createdAt: Date;
};

/** Which side of `isActive` to read. Public pages only see "listed". */
export type BankStatus = "listed" | "removed" | "all";

/** How the bank is ordered: by pack, or by when an entry was added. */
export type BankSort = "pack" | "newest" | "oldest";

/** Values a filter shows only, and values it hides. */
export type Facet<T = string> = { only?: readonly T[]; not?: readonly T[] };

export type BankFilters = {
  q?: string;
  /** Ladder packs by order. */
  packs?: Facet<number>;
  /** Special packs by ID. */
  specialPacks?: Facet<number>;
  /** Staff only: special packs' maps beside the ladder's when no pack is picked. */
  everyPack?: boolean;
  category?: Facet;
  mod?: Facet;
  length?: Facet;
  speed?: Facet;
  /** Staff only. Defaults to "listed" everywhere else. */
  status?: BankStatus;
  /** Staff only: entries carrying a dropped category, or none at all. */
  staleLabels?: boolean;
  /** Defaults to "pack". */
  sort?: BankSort;
};

/** One screen of the bank. Enough to scroll, few enough to stay cheap. */
export const BANK_PAGE_SIZE = 48;

export type BankPage = {
  rows: BankRow[];
  /** Every entry matching the filters, not just the ones on this page. */
  total: number;
  /** Clamped into range, so a hand typed page never shows an empty list. */
  page: number;
  pageCount: number;
  pageSize: number;
};

const bankSelection = {
  entryId: entries.id,
  osuBeatmapId: beatmaps.osuBeatmapId,
  osuBeatmapsetId: beatmaps.osuBeatmapsetId,
  title: beatmaps.title,
  version: beatmaps.version,
  mapper: beatmaps.mapper,
  listUrl: beatmaps.listUrl,
  cardUrl: beatmaps.cardUrl,
  mod: entries.mod,
  tierOrder: entries.tierOrder,
  pack: packSelection,
  categories: entries.categories,
  lengthBucket: entries.lengthBucket,
  speedBucket: entries.speedBucket,
  stars: entries.stars,
  bpm: entries.bpm,
  drainSeconds: entries.drainSeconds,
  cs: entries.cs,
  ar: entries.ar,
  od: entries.od,
  judgedByName: entries.judgedByName,
  isActive: entries.isActive,
  createdAt: entries.createdAt,
};

/** Entries with their beatmap and special pack, which is what bankSelection reads. */
const bankFrom = () =>
  db
    .select(bankSelection)
    .from(entries)
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .leftJoin(packs, eq(entries.packId, packs.id));

function shape(rows: Array<Record<string, unknown>>): BankRow[] {
  return rows.map((r) => ({
    ...(r as Omit<BankRow, "drain">),
    drain: secondsToDrain((r as { drainSeconds: number | null }).drainSeconds),
  })) as BankRow[];
}

/** The active/removed half of a filter set, shared by the count queries. */
function statusWhere(status: BankStatus = "listed") {
  if (status === "all") return undefined;
  return eq(entries.isActive, status !== "removed");
}

function bankWhere(filters: BankFilters) {
  const where = [];
  const status = statusWhere(filters.status);
  if (status) where.push(status);
  if (filters.staleLabels) {
    where.push(
      or(
        not(arrayContained(entries.categories, CATEGORIES)),
        raw`cardinality(${entries.categories}) = 0`,
      )!,
    );
  }
  where.push(...packWhere(filters));
  if (filters.category?.only?.length) where.push(hasCategory(filters.category.only));
  if (filters.category?.not?.length) where.push(not(hasCategory(filters.category.not)));
  where.push(...columnWhere(entries.mod, filters.mod));
  where.push(...columnWhere(entries.lengthBucket, filters.length));
  where.push(...columnWhere(entries.speedBucket, filters.speed));
  if (filters.q) {
    const like = "%" + filters.q + "%";
    where.push(
      or(
        ilike(beatmaps.title, like),
        ilike(beatmaps.version, like),
        ilike(beatmaps.mapper, like),
        ilike(beatmaps.artist, like),
      )!,
    );
  }
  return and(...where);
}

/** Picked packs, ladder and special. With none picked, the ladder unless `everyPack`. */
function packWhere(filters: BankFilters): SQL[] {
  const ladder = filters.packs ?? {};
  const special = filters.specialPacks ?? {};
  const where: SQL[] = [];

  const shown = [
    ladder.only?.length ? and(onLadder, inArray(entries.tierOrder, [...ladder.only])) : undefined,
    special.only?.length ? inArray(entries.packId, [...special.only]) : undefined,
  ].filter((c) => c !== undefined);
  if (shown.length) where.push(or(...shown)!);
  else if (!filters.everyPack) where.push(onLadder);

  if (ladder.not?.length) {
    where.push(not(and(onLadder, inArray(entries.tierOrder, [...ladder.not]))!));
  }
  if (special.not?.length) {
    where.push(or(isNull(entries.packId), notInArray(entries.packId, [...special.not]))!);
  }
  return where;
}

/** A one-value column held to a facet. An empty column is never hidden. */
function columnWhere(column: AnyPgColumn, facet: Facet | undefined): SQL[] {
  const where: SQL[] = [];
  if (facet?.only?.length) where.push(inArray(column, [...facet.only]));
  if (facet?.not?.length) where.push(or(isNull(column), notInArray(column, [...facet.not]))!);
  return where;
}

/** Entries carrying any spelling of these categories, folded the way normalizeCategory folds. */
function hasCategory(categories: readonly string[]): SQL {
  const keys = [...new Set(categories.flatMap(categoryKeys))];
  if (!keys.length) return raw`false`;
  return raw`exists (select 1 from unnest(${entries.categories}) as c(label)
    where regexp_replace(lower(c.label), '[^a-z0-9+]', '', 'g') in ${keys})`;
}

/* The ladder, then each special pack. Hardest pack first, hardest map
   within it. The entry ID breaks ties, so a paged list keeps a stable
   order across queries. */
const bankOrder = [
  raw`${entries.packId} asc nulls first`,
  desc(entries.tierOrder),
  desc(entries.stars),
  desc(entries.id),
];

/** The bank's order under a sort. By date, ladder and special packs mix. */
export function bankOrderFor(sort: BankSort = "pack") {
  if (sort === "newest") return [desc(entries.createdAt), desc(entries.id)];
  if (sort === "oldest") return [asc(entries.createdAt), asc(entries.id)];
  return bankOrder;
}

/** The whole filtered bank, for staff screens and one pack's page. The bank itself takes a page. */
export async function getBank(filters: BankFilters = {}): Promise<BankRow[]> {
  const rows = await bankFrom()
    .where(bankWhere(filters))
    .orderBy(...bankOrderFor(filters.sort))
    .limit(1000);

  return shape(rows);
}

/**
 * One page of the bank, plus how many entries the filters match. The count
 * runs first and clamps the page, so a number past the end shows the last
 * page rather than an empty list.
 */
export async function getBankPage(
  filters: BankFilters = {},
  page = 1,
): Promise<BankPage> {
  const where = bankWhere(filters);

  const [counted] = await db
    .select({ n: raw<number>`count(*)::int` })
    .from(entries)
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .where(where);

  const total = counted?.n ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / BANK_PAGE_SIZE));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), pageCount);

  const rows = total
    ? await bankFrom()
        .where(where)
        .orderBy(...bankOrderFor(filters.sort))
        .limit(BANK_PAGE_SIZE)
        .offset((current - 1) * BANK_PAGE_SIZE)
    : [];

  return {
    rows: shape(rows),
    total,
    page: current,
    pageCount,
    pageSize: BANK_PAGE_SIZE,
  };
}

/** Entry counts per pack, for the ladder grid and the pack picker. */
export async function getTierCounts(
  status: BankStatus = "listed",
): Promise<Map<number, number>> {
  const rows = await db
    .select({ tierOrder: entries.tierOrder, n: raw<number>`count(*)::int` })
    .from(entries)
    .where(and(statusWhere(status), onLadder))
    .groupBy(entries.tierOrder);
  return new Map(rows.map((r) => [r.tierOrder, r.n]));
}

export type SpecialPackRow = SpecialPack & { description: string | null; maps: number };

/** Every special pack, oldest first, with how many listed maps each holds. */
export async function getSpecialPacks(): Promise<SpecialPackRow[]> {
  return db
    .select({
      ...packSelection,
      description: packs.description,
      maps: raw<number>`(count(${entries.id}) filter (where ${entries.isActive}))::int`,
    })
    .from(packs)
    .leftJoin(entries, eq(entries.packId, packs.id))
    .groupBy(packs.id)
    .orderBy(asc(packs.id));
}

/** One special pack, or null. */
export async function getSpecialPack(id: number): Promise<SpecialPackRow | null> {
  return (await getSpecialPacks()).find((p) => p.id === id) ?? null;
}

/**
 * Listed entries per pack and set of categories, for the staff coverage
 * grid. A map counts once in each of its categories, and dropped labels
 * come back as they are.
 */
export async function getCoverage(): Promise<
  Array<{ tierOrder: number; categories: string[]; n: number }>
> {
  return db
    .select({
      tierOrder: entries.tierOrder,
      categories: entries.categories,
      n: raw<number>`count(*)::int`,
    })
    .from(entries)
    .where(and(eq(entries.isActive, true), onLadder))
    .groupBy(entries.tierOrder, entries.categories);
}

export async function getBankStats() {
  const [row] = await db
    .select({
      total: raw<number>`count(*)::int`,
      hardest: raw<number | null>`max(${entries.stars})`,
    })
    .from(entries)
    .where(and(eq(entries.isActive, true), onLadder));
  return { total: row?.total ?? 0, hardest: row?.hardest ?? null };
}

/** One value a filter offers, and how many entries carry it. */
export type FacetOption = { value: string; n: number };

export type Facets = {
  categories: FacetOption[];
  mods: FacetOption[];
  lengths: FacetOption[];
  speeds: FacetOption[];
};

/**
 * Values present in the bank with their counts, for the filters. Grouped in
 * SQL, so this stays a few dozen rows however big the bank gets. Old
 * category spellings count under their current name. `everyPack` reads
 * special packs' maps too.
 */
export async function getFacets(status: BankStatus = "listed", everyPack = false): Promise<Facets> {
  const rows = await db
    .select({
      categories: entries.categories,
      mod: entries.mod,
      lengthBucket: entries.lengthBucket,
      speedBucket: entries.speedBucket,
      n: raw<number>`count(*)::int`,
    })
    .from(entries)
    .where(and(statusWhere(status), everyPack ? undefined : onLadder))
    .groupBy(entries.categories, entries.mod, entries.lengthBucket, entries.speedBucket);

  // Each filter in its own scale's order, with unknown values last.
  const tally = (pairs: Array<[string | null, number]>, order: string[]): FacetOption[] => {
    const counts = new Map<string, number>();
    for (const [v, n] of pairs) if (v) counts.set(v, (counts.get(v) ?? 0) + n);
    return orderByScale([...counts.keys()], order).map((value) => ({ value, n: counts.get(value)! }));
  };

  return {
    categories: tally(
      rows.flatMap((r) => normalizeCategories(r.categories).map((c): [string, number] => [c, r.n])),
      CATEGORIES,
    ),
    mods: tally(rows.map((r) => [r.mod, r.n]), MODS),
    lengths: tally(rows.map((r) => [r.lengthBucket, r.n]), LENGTHS),
    speeds: tally(rows.map((r) => [r.speedBucket, r.n]), SPEEDS),
  };
}

export async function getRecentEntries(limit = 4): Promise<BankRow[]> {
  const rows = await bankFrom()
    .where(and(eq(entries.isActive, true), onLadder))
    .orderBy(desc(entries.createdAt))
    .limit(limit);
  return shape(rows);
}

/* ------------------------------------------------------- map of the day */

export type DailyMap = {
  day: string;
  map: BankRow;
  /** The admin who set the day, null for the daily pick. */
  byName: string | null;
  /** Players who passed it that day. */
  players: number;
};

export type DailyDay = {
  day: string;
  map: BankRow | null;
  byName: string | null;
  /** An admin set it. */
  manual: boolean;
  /** Not stored yet: what the daily pick would show. */
  planned: boolean;
};

/** Listed ladder entries, which the daily pick chooses from. */
function dailyCandidates(): Promise<DailyCandidate[]> {
  return db
    .select({ entryId: entries.id, tierOrder: entries.tierOrder })
    .from(entries)
    .where(and(eq(entries.isActive, true), onLadder));
}

/** Stored days in [from, to). */
function dailyRows(from: string, to: string) {
  return db
    .select({
      day: dailyMaps.day,
      entryId: dailyMaps.entryId,
      byId: dailyMaps.byId,
      byName: users.username,
    })
    .from(dailyMaps)
    .leftJoin(users, eq(dailyMaps.byId, users.id))
    .where(and(gte(dailyMaps.day, from), lt(dailyMaps.day, to)))
    .orderBy(asc(dailyMaps.day));
}

/**
 * The map of the day. Stores the daily pick the first time a day is read,
 * and picks again when the stored map has left the ladder.
 */
export async function getDailyMap(day = dayKey()): Promise<DailyMap | null> {
  const [candidates, [row]] = await Promise.all([dailyCandidates(), dailyRows(day, addDays(day, 1))]);
  const listed = new Set(candidates.map((c) => c.entryId));
  let entryId = row && listed.has(row.entryId) ? row.entryId : null;
  let byName = row && entryId != null ? row.byName : null;

  if (entryId == null) {
    const recent = await dailyRows(addDays(day, -DAILY_GAP), day);
    entryId = pickDaily(day, candidates, new Set(recent.map((r) => r.entryId)));
    if (entryId == null) return null;
    if (row) {
      await db
        .update(dailyMaps)
        .set({ entryId, byId: null })
        .where(and(eq(dailyMaps.day, day), eq(dailyMaps.entryId, row.entryId)));
    } else {
      await db.insert(dailyMaps).values({ day, entryId }).onConflictDoNothing();
    }
    const [stored] = await dailyRows(day, addDays(day, 1));
    if (stored) ({ entryId, byName } = stored);
  }

  const [[map], [count]] = await Promise.all([
    getEntriesByIds([entryId]),
    db
      .select({ n: raw<number>`count(distinct ${playHistory.userId})::int` })
      .from(playHistory)
      .innerJoin(users, eq(playHistory.userId, users.id))
      .where(and(eq(playHistory.entryId, entryId), onDay(day))),
  ]);
  return map ? { day, map, byName, players: count?.n ?? 0 } : null;
}

/** Passes made on a UTC day by players not banned. Needs users joined. */
const onDay = (day: string) =>
  and(
    eq(playHistory.passed, true),
    isNull(users.bannedAt),
    gte(playHistory.playedAt, new Date(day + "T00:00:00Z")),
    lt(playHistory.playedAt, new Date(addDays(day, 1) + "T00:00:00Z")),
  );

/** The order of a map's leaderboard, over the play history. */
const historyOrder = raw`${playHistory.gradeRank}, ${playHistory.missCount}, ${playHistory.accuracy} desc nulls last, ${playHistory.playedAt}, ${playHistory.osuScoreId}`;

export type DailyScore = {
  rank: number;
  userId: number;
  osuUserId: number;
  username: string;
  avatarUrl: string | null;
  countryCode: string | null;
  look: unknown;
  grade: string;
  missCount: number;
  accuracy: number | null;
  playedAt: Date;
};

/** A day's leaderboard on its map: each player's best pass made that day. */
export async function getDailyBoard(day: string, entryId: number, limit = 100): Promise<DailyScore[]> {
  const best = db
    .selectDistinctOn([playHistory.userId], {
      userId: raw<number>`${playHistory.userId}`.as("player"),
      osuUserId: users.osuUserId,
      username: users.username,
      avatarUrl: users.avatarUrl,
      countryCode: users.countryCode,
      look: users.look,
      grade: playHistory.grade,
      gradeRank: playHistory.gradeRank,
      missCount: playHistory.missCount,
      accuracy: playHistory.accuracy,
      playedAt: playHistory.playedAt,
      scoreId: playHistory.osuScoreId,
    })
    .from(playHistory)
    .innerJoin(users, eq(playHistory.userId, users.id))
    .where(and(eq(playHistory.entryId, entryId), onDay(day)))
    .orderBy(playHistory.userId, historyOrder)
    .as("best");
  const rows = await db
    .select()
    .from(best)
    .orderBy(asc(best.gradeRank), asc(best.missCount), raw`${best.accuracy} desc nulls last`, asc(best.playedAt), asc(best.scoreId))
    .limit(limit);
  return rows.map(({ scoreId: _s, gradeRank: _g, ...r }, i) => ({ ...r, grade: r.grade ?? "Pass", rank: i + 1 }));
}

/** A past day's stored map, or null when that day has none. */
export async function getPastDaily(day: string): Promise<{ day: string; map: BankRow } | null> {
  const [row] = await dailyRows(day, addDays(day, 1));
  const [map] = row ? await getEntriesByIds([row.entryId]) : [];
  return map ? { day, map } : null;
}

export type DailyResult = { day: string; map: BankRow; winner: DailyScore | null; players: number };

/** The `count` stored days before `before`, newest first, each with its winner. */
export async function getDailyResults(before: string, count: number): Promise<DailyResult[]> {
  const days = await db
    .select({ day: dailyMaps.day, entryId: dailyMaps.entryId })
    .from(dailyMaps)
    .where(lt(dailyMaps.day, before))
    .orderBy(desc(dailyMaps.day))
    .limit(count);
  const [maps, boards] = await Promise.all([
    getEntriesByIds([...new Set(days.map((d) => d.entryId))]),
    Promise.all(days.map((d) => getDailyBoard(d.day, d.entryId, 1000))),
  ]);
  const byId = new Map(maps.map((m) => [m.entryId, m]));
  return days.flatMap((d, i) => {
    const map = byId.get(d.entryId);
    return map ? [{ day: d.day, map, winner: boards[i][0] ?? null, players: boards[i].length }] : [];
  });
}

/** Marks a day's result as announced. False when it already was, or the day has no map. */
export async function claimDailyAnnouncement(day: string): Promise<boolean> {
  const rows = await db
    .update(dailyMaps)
    .set({ announcedAt: new Date() })
    .where(and(eq(dailyMaps.day, day), isNull(dailyMaps.announcedAt)))
    .returning({ day: dailyMaps.day });
  return rows.length > 0;
}

/**
 * Every day in [from, to): stored days as stored, and from today on, the
 * daily pick for days nobody set, each counting the days before it as recent.
 */
export async function getDailyDays(from: string, to: string, today = dayKey()): Promise<DailyDay[]> {
  const start = from < today ? from : today;
  const [candidates, stored] = await Promise.all([
    dailyCandidates(),
    dailyRows(addDays(start, -DAILY_GAP), to > today ? to : addDays(today, 1)),
  ]);
  const listed = new Set(candidates.map((c) => c.entryId));

  const shown = new Map<string, { entryId: number; byName: string | null; manual: boolean; planned: boolean }>();
  for (const r of stored) {
    if (r.day < today || r.byId != null || r.day === today) {
      shown.set(r.day, { entryId: r.entryId, byName: r.byName, manual: r.byId != null, planned: false });
    }
  }

  const recent: Array<{ day: string; entryId: number }> = stored
    .filter((r) => r.day < today)
    .map((r) => ({ day: r.day, entryId: r.entryId }));
  for (let day = today; day < to; day = addDays(day, 1)) {
    const kept = shown.get(day);
    if (!kept || !listed.has(kept.entryId)) {
      const floor = addDays(day, -DAILY_GAP);
      const ids = new Set(recent.filter((r) => r.day >= floor).map((r) => r.entryId));
      const entryId = pickDaily(day, candidates, ids);
      if (entryId == null) break;
      shown.set(day, { entryId, byName: null, manual: false, planned: true });
    }
    recent.push({ day, entryId: shown.get(day)!.entryId });
  }

  const maps = new Map(
    (await getEntriesByIds([...new Set([...shown.values()].map((s) => s.entryId))])).map((m) => [m.entryId, m]),
  );
  const days: DailyDay[] = [];
  for (let day = from; day < to; day = addDays(day, 1)) {
    const s = shown.get(day);
    days.push({
      day,
      map: s ? maps.get(s.entryId) ?? null : null,
      byName: s?.byName ?? null,
      manual: s?.manual ?? false,
      planned: s?.planned ?? false,
    });
  }
  return days;
}

/** Listed ladder entries by beatmap ID, osu! link or name, for the daily calendar. */
export async function findDailyEntries(q: string, limit = 8): Promise<BankRow[]> {
  const text = q.trim();
  if (!text) return [];
  const id = text.match(/#osu\/(\d+)|\/b(?:eatmaps?)?\/(\d+)|^(\d+)$/);
  const osuId = id ? Number(id[1] ?? id[2] ?? id[3]) : null;
  const like = "%" + text + "%";
  const rows = await bankFrom()
    .where(
      and(
        eq(entries.isActive, true),
        onLadder,
        osuId != null
          ? eq(beatmaps.osuBeatmapId, osuId)
          : or(ilike(beatmaps.title, like), ilike(beatmaps.version, like), ilike(beatmaps.mapper, like))!,
      ),
    )
    .orderBy(...bankOrder)
    .limit(limit);
  return shape(rows);
}

/* -------------------------------------------------------- maps for you */

export type Recommendations = { target: Target; maps: BankRow[] };

/** Ladder maps a player hasn't played, near the star rating their plays point to. */
export async function getRecommendations(userId: number, seed = 0, count = 6): Promise<Recommendations> {
  const [plays, [user]] = await Promise.all([
    getProfilePlays(userId),
    db.select({ globalRank: users.globalRank }).from(users).where(eq(users.id, userId)),
  ]);
  const target = targetStars(plays, user?.globalRank ?? null);
  const played = new Set(plays.map((p) => p.entryId));

  let maps: BankRow[] = [];
  for (const spread of [0.6, 1.2, 2.5]) {
    const rows = await bankFrom()
      .where(
        and(
          eq(entries.isActive, true),
          onLadder,
          gte(entries.stars, target.stars - spread),
          lt(entries.stars, target.stars + spread),
        ),
      )
      .limit(400);
    maps = pickMaps(shape(rows), target.stars, played, count, seed);
    if (maps.length >= count) break;
  }
  return { target, maps };
}

/** A map that would raise the player's level, with the result to go for. */
export type GainPick = { map: BankRow; gain: Gain };

/** The ladder maps that would raise a player's level most. `turn` steps through further sets. */
export async function getGains(userId: number, turn = 0, count = 6): Promise<GainPick[]> {
  const [plays, maps] = await Promise.all([
    getProfilePlays(userId),
    db
      .select({
        entryId: entries.id,
        tierOrder: entries.tierOrder,
        categories: entries.categories,
        noteCount: beatmaps.noteCount,
      })
      .from(entries)
      .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
      .where(and(eq(entries.isActive, true), onLadder)),
  ]);
  const picks = pickGains(findGains(plays, maps), count, turn);
  const rows = new Map((await getEntriesByIds(picks.map((g) => g.entryId))).map((m) => [m.entryId, m]));
  return picks.flatMap((gain) => {
    const map = rows.get(gain.entryId);
    return map ? [{ map, gain }] : [];
  });
}

/** Some entries by their IDs, in the bank's own order. */
export async function getEntriesByIds(ids: number[]): Promise<BankRow[]> {
  if (!ids.length) return [];
  const rows = await bankFrom()
    .where(inArray(entries.id, ids))
    .orderBy(...bankOrder);
  return shape(rows);
}

/** Every entry key already on the ladder, so the importer can spot repeats. */
export async function getExistingEntryKeys(): Promise<Set<string>> {
  const rows = await db
    .select({ osuBeatmapId: beatmaps.osuBeatmapId, mod: entries.mod })
    .from(entries)
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id));
  return new Set(rows.map((r) => r.osuBeatmapId + "|" + r.mod));
}

/* ------------------------------------------------------------------ staff */

export async function getPendingSuggestions() {
  return db
    .select({
      id: suggestions.id,
      osuBeatmapId: suggestions.osuBeatmapId,
      osuBeatmapsetId: suggestions.osuBeatmapsetId,
      title: suggestions.title,
      version: suggestions.version,
      mapper: suggestions.mapper,
      mod: suggestions.mod,
      tierOrder: suggestions.proposedTierOrder,
      categories: suggestions.proposedCategories,
      stars: suggestions.stars,
      bpm: suggestions.bpm,
      drainSeconds: suggestions.drainSeconds,
      cs: suggestions.cs,
      ar: suggestions.ar,
      od: suggestions.od,
      lengthBucket: suggestions.proposedLength,
      speedBucket: suggestions.proposedSpeed,
      batchId: suggestions.batchId,
      createdAt: suggestions.createdAt,
      submittedBy: users.username,
    })
    .from(suggestions)
    .leftJoin(users, eq(suggestions.submittedById, users.id))
    .where(eq(suggestions.status, "pending"))
    .orderBy(asc(suggestions.batchId), asc(suggestions.id));
}


export async function getStaffStats() {
  const [pending] = await db
    .select({ n: raw<number>`count(*)::int` })
    .from(suggestions)
    .where(eq(suggestions.status, "pending"));
  const [needPack] = await db
    .select({ n: raw<number>`count(*)::int` })
    .from(suggestions)
    .where(
      and(eq(suggestions.status, "pending"), raw`${suggestions.proposedTierOrder} is null`),
    );
  const [bank] = await db
    .select({ n: raw<number>`count(*)::int` })
    .from(entries)
    .where(eq(entries.isActive, true));
  const [players] = await db.select({ n: raw<number>`count(*)::int` }).from(users);
  return {
    pending: pending?.n ?? 0,
    needPack: needPack?.n ?? 0,
    bank: bank?.n ?? 0,
    players: players?.n ?? 0,
  };
}

/* ----------------------------------------------------------------- roles */

const roleView = (r: typeof roles.$inferSelect): RoleView => ({
  key: customRoleKey(r.id),
  name: r.name,
  permissions: r.permissions.filter(isPermission),
  builtIn: false,
});

/** Where the order the roles rank in is kept, as role keys from highest down. */
export const ROLE_ORDER_KEY = "role_order";

/** Every staff role from highest to lowest, as the roles board ranks them. */
export async function getRoles(): Promise<RoleView[]> {
  const [custom, [order]] = await Promise.all([
    db.select().from(roles).orderBy(asc(roles.id)),
    db
      .select({ value: siteConfig.value })
      .from(siteConfig)
      .where(eq(siteConfig.key, ROLE_ORDER_KEY)),
  ]);
  return orderRoles([...BUILT_IN_ROLES, ...custom.map(roleView)], order ? order.value.split(",") : []);
}

/** The role a user row's key names; a key that names none reads as a player. */
export async function getRole(key: string): Promise<RoleView> {
  const builtIn = BUILT_IN_ROLES.find((r) => r.key === key);
  if (builtIn) return builtIn;
  const id = customRoleId(key);
  if (id == null) return PLAYER;
  const [row] = await db.select().from(roles).where(eq(roles.id, id));
  return row ? roleView(row) : PLAYER;
}

/* --------------------------------------------------------------- profile */

/**
 * Every play a profile shows, newest first: visible scores on maps still on
 * the ladder, special packs left out. All of them, since top plays are
 * ranked by EXP across the lot.
 */
export async function getProfilePlays(userId: number) {
  return db
    .select({
      scoreId: scores.id,
      grade: scores.grade,
      missCount: scores.missCount,
      accuracy: scores.accuracy,
      isFc: scores.isFc,
      isPerfect: scores.isPerfect,
      maxCombo: scores.maxCombo,
      playedAt: scores.playedAt,
      createdAt: scores.createdAt,
      importedAt: scores.importedAt,
      entryId: entries.id,
      tierOrder: entries.tierOrder,
      mod: entries.mod,
      categories: entries.categories,
      speedBucket: entries.speedBucket,
      stars: entries.stars,
      noteCount: beatmaps.noteCount,
      osuBeatmapId: beatmaps.osuBeatmapId,
      osuBeatmapsetId: beatmaps.osuBeatmapsetId,
      title: beatmaps.title,
      version: beatmaps.version,
      mapper: beatmaps.mapper,
    })
    .from(scores)
    .innerJoin(entries, eq(scores.entryId, entries.id))
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .where(
      and(
        eq(scores.userId, userId),
        eq(scores.isHidden, false),
        eq(entries.isActive, true),
        onLadder,
      ),
    )
    .orderBy(desc(scores.playedAt), desc(scores.id));
}

export type ProfilePlay = Awaited<ReturnType<typeof getProfilePlays>>[number];

/** A player's plays on a map, newest first, and how many there are of each kind. */
export async function getPlaysOn(entryId: number, userId: number, limit = 100) {
  const mine = and(eq(playHistory.entryId, entryId), eq(playHistory.userId, userId));
  const [rows, [count]] = await Promise.all([
    db
      .select({
        osuScoreId: playHistory.osuScoreId,
        passed: playHistory.passed,
        completion: playHistory.completion,
        missCount: playHistory.missCount,
        accuracy: playHistory.accuracy,
        grade: playHistory.grade,
        gradeRank: playHistory.gradeRank,
        playedAt: playHistory.playedAt,
      })
      .from(playHistory)
      .where(mine)
      .orderBy(desc(playHistory.playedAt), desc(playHistory.osuScoreId))
      .limit(limit),
    db
      .select({
        plays: raw<number>`count(*)::int`,
        passes: raw<number>`(count(*) filter (where ${playHistory.passed}))::int`,
      })
      .from(playHistory)
      .where(mine),
  ]);
  return { rows, plays: count?.plays ?? 0, passes: count?.passes ?? 0 };
}

export type HistoryPlay = Awaited<ReturnType<typeof getPlaysOn>>["rows"][number];

/** A player's main and category levels at the end of each stored day, oldest first. */
export async function getLevelHistory(userId: number) {
  return db
    .select({
      scope: levelHistory.scope,
      day: levelHistory.day,
      exp: levelHistory.exp,
      tierOrder: levelHistory.tierOrder,
      progress: levelHistory.progress,
    })
    .from(levelHistory)
    .where(and(eq(levelHistory.userId, userId), inArray(levelHistory.scope, [MAIN_LEVEL, ...CATEGORIES])))
    .orderBy(asc(levelHistory.day));
}

/**
 * A player's place on the main and category leaderboards and among their
 * country, for every day since all players' levels are recorded. Ordered
 * like getRankings; days without EXP are left out.
 */
export async function getRankHistory(userId: number): Promise<Array<RankDay & { scope: string }>> {
  const scopes = raw.join([MAIN_LEVEL, ...CATEGORIES].map((s) => raw`${s}`), raw`, `);
  const rows = await db.execute<RankDay & { scope: string }>(raw`
    with spans as (
      select h.user_id, h.scope, u.country_code, h.exp, h.day as since,
        lead(h.day) over (partition by h.user_id, h.scope order by h.day) as until
      from ${levelHistory} h
      join ${users} u on u.id = h.user_id
      where h.scope in (${scopes}) and u.banned_at is null
    ),
    start as (
      select (updated_at at time zone 'UTC')::date as day from ${siteConfig} where key = ${HISTORY_KEY}
    ),
    daily as (
      select s.user_id, s.scope, s.country_code, s.exp, d.at::date as day
      from spans s, start, generate_series(
        greatest(s.since, start.day)::timestamp,
        coalesce(s.until - 1, (now() at time zone 'UTC')::date)::timestamp,
        interval '1 day'
      ) as d(at)
      where s.exp > 0
    )
    select me.scope, me.day::text as day, count(*)::int as global,
      nullif(count(*) filter (where o.country_code = me.country_code), 0)::int as country
    from daily me
    join daily o on o.scope = me.scope and o.day = me.day
      and (o.exp > me.exp or (o.exp = me.exp and o.user_id <= me.user_id))
    where me.user_id = ${userId}
    group by me.scope, me.day
    order by me.scope, me.day`);
  return [...rows];
}

/* ---------------------------------------------------------- level changes */

const changeSelection = {
  id: levelChanges.id,
  kind: levelChanges.kind,
  detail: levelChanges.detail,
  before: levelChanges.before,
  after: levelChanges.after,
  createdAt: levelChanges.createdAt,
  osuBeatmapId: beatmaps.osuBeatmapId,
  setId: beatmaps.osuBeatmapsetId,
  title: beatmaps.title,
  version: beatmaps.version,
  mod: entries.mod,
  tierOrder: entries.tierOrder,
};

const changesFrom = () =>
  db
    .select(changeSelection)
    .from(levelChanges)
    .leftJoin(entries, eq(levelChanges.entryId, entries.id))
    .leftJoin(beatmaps, eq(entries.beatmapId, beatmaps.id));

type ChangeRow = Awaited<ReturnType<ReturnType<typeof changesFrom>["execute"]>>[number];

function changeView(r: ChangeRow): ChangeView {
  const before = readSnapshot(r.before) ?? snapshotOf([]);
  const after = readSnapshot(r.after) ?? snapshotOf([]);
  const kind = r.kind as ChangeKind;
  const detail = (r.detail ?? null) as ChangeDetail | null;
  return {
    id: r.id,
    at: r.createdAt.toISOString(),
    kind,
    text: changeText(kind, detail),
    exp: (after[MAIN_LEVEL]?.exp ?? 0) - (before[MAIN_LEVEL]?.exp ?? 0),
    tier: detail?.tier ?? null,
    levels: packMoves(before, after),
    map:
      r.osuBeatmapId != null && r.title != null && r.mod != null && r.tierOrder != null
        ? {
            osuBeatmapId: r.osuBeatmapId,
            setId: r.setId,
            title: r.title,
            version: r.version,
            mod: r.mod,
            tierOrder: r.tierOrder,
          }
        : null,
  };
}

/**
 * A player's newest level changes for the bell, and when they last saw
 * them: on opening the bell or on closing their profile's popup.
 */
export async function getBell(
  userId: number,
  limit = 30,
): Promise<{ changes: ChangeView[]; seenAt: Date | null }> {
  const [rows, [me]] = await Promise.all([
    changesFrom()
      .where(eq(levelChanges.userId, userId))
      .orderBy(desc(levelChanges.createdAt), desc(levelChanges.id))
      .limit(limit),
    db
      .select({ changes: users.changesSeenAt, progress: users.progressSeenAt })
      .from(users)
      .where(eq(users.id, userId)),
  ]);
  const seen = [me?.changes, me?.progress].filter((d): d is Date => d != null);
  return {
    changes: rows.map(changeView),
    seenAt: seen.length ? new Date(Math.max(...seen.map((d) => d.getTime()))) : null,
  };
}

/** The level changes since the player last looked at their profile, oldest first. */
export async function getChangesSinceSeen(userId: number): Promise<ChangeView[]> {
  const rows = await changesFrom()
    .where(
      and(
        eq(levelChanges.userId, userId),
        raw`${levelChanges.createdAt} > (select ${users.progressSeenAt} from ${users} where ${users.id} = ${userId})`,
      ),
    )
    .orderBy(asc(levelChanges.createdAt), asc(levelChanges.id))
    .limit(200);
  return rows.map(changeView);
}

export type ScoreLine = {
  entryId: number;
  osuBeatmapId: number;
  osuBeatmapsetId: number | null;
  artist: string | null;
  title: string;
  version: string | null;
  mapper: string | null;
  mod: string;
  tierOrder: number;
  /** The special pack a map sits in, off the ladder. */
  pack: SpecialPack | null;
  categories: string[];
  stars: number | null;
  noteCount: number | null;
  grade: string;
  missCount: number;
  accuracy: number | null;
};

/** The maps behind a sync's imports, in the order they were imported. */
export async function describeScores(
  imported: Array<{ entryId: number; grade: string; missCount: number; accuracy: number | null }>,
): Promise<ScoreLine[]> {
  if (!imported.length) return [];
  const rows = await db
    .select({
      entryId: entries.id,
      osuBeatmapId: beatmaps.osuBeatmapId,
      osuBeatmapsetId: beatmaps.osuBeatmapsetId,
      artist: beatmaps.artist,
      title: beatmaps.title,
      version: beatmaps.version,
      mapper: beatmaps.mapper,
      mod: entries.mod,
      tierOrder: entries.tierOrder,
      pack: packSelection,
      categories: entries.categories,
      stars: entries.stars,
      noteCount: beatmaps.noteCount,
    })
    .from(entries)
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .leftJoin(packs, eq(entries.packId, packs.id))
    .where(inArray(entries.id, imported.map((i) => i.entryId)));
  const byId = new Map(rows.map((r) => [r.entryId, r]));
  return imported.flatMap((i) => {
    const r = byId.get(i.entryId);
    return r ? [{ ...r, grade: i.grade, missCount: i.missCount, accuracy: i.accuracy }] : [];
  });
}

/** "Title [Diff] +DT", the way the bank names an entry. */
export function entryName(s: { title: string; version: string | null; mod: string }): string {
  const diff = s.version ? " [" + s.version + "]" : "";
  const mod = s.mod && s.mod !== "NM" ? " +" + s.mod : "";
  return s.title + diff + mod;
}

/** "A (2 misses)", or the top two grades by what they mean. */
export function gradeText(s: { grade: string; missCount: number }): string {
  if (s.grade === "SSS") return "SSS (100%)";
  if (s.grade === "SS") return "SS (FC)";
  return s.grade + " (" + s.missCount + (s.missCount === 1 ? " miss)" : " misses)");
}

/** Per entry leaderboard: best grade first, then misses, then accuracy. */
const boardScore = {
  scoreId: scores.id,
  userId: users.id,
  osuUserId: users.osuUserId,
  username: users.username,
  avatarUrl: users.avatarUrl,
  countryCode: users.countryCode,
  look: users.look,
  grade: scores.grade,
  missCount: scores.missCount,
  accuracy: scores.accuracy,
  maxCombo: scores.maxCombo,
  isFc: scores.isFc,
  mods: scores.mods,
  playedAt: scores.playedAt,
};

export type BoardScore = {
  rank: number;
  scoreId: number;
  userId: number;
  osuUserId: number;
  username: string;
  avatarUrl: string | null;
  countryCode: string | null;
  /** The shop items the player has on. */
  look: unknown;
  grade: string;
  missCount: number;
  accuracy: number | null;
  maxCombo: number | null;
  isFc: boolean;
  mods: string;
  playedAt: Date | null;
};

/** Who can appear on a map's board: visible scores by players not banned. */
const onBoard = (entryId: number) =>
  and(eq(scores.entryId, entryId), eq(scores.isHidden, false), isNull(users.bannedAt));

/**
 * How a map's leaderboard is ordered: grade, then misscount, then accuracy,
 * then whoever set it first. One fragment, read both by the list below and
 * by the row_number that ranks a single player.
 */
export const boardOrder = raw`${scores.gradeRank}, ${scores.missCount}, ${scores.accuracy} desc nulls last, ${scores.playedAt} asc nulls last, ${scores.id}`;

/** A player's place on a board, counted under that same order. */
export const boardRank = raw<number>`(row_number() over (order by ${boardOrder}))::int`;

/** That order in words, for the caption over a board. */
export const BOARD_ORDER_TEXT =
  "Best grade first, then the misscount, then accuracy. A tie goes to whoever set it first.";

/** A map's leaderboard, best first. */
export async function getEntryLeaderboard(entryId: number, limit = 50): Promise<BoardScore[]> {
  const rows = await db
    .select(boardScore)
    .from(scores)
    .innerJoin(users, eq(scores.userId, users.id))
    .where(onBoard(entryId))
    .orderBy(boardOrder)
    .limit(limit);
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

/** A player's best on a map and where it stands, or null if they have none. */
export async function getEntryRankOf(entryId: number, userId: number): Promise<BoardScore | null> {
  const ranked = db
    .select({
      ...boardScore,
      // Both tables have an id; inside a subquery each needs its own name.
      scoreId: raw<number>`${scores.id}`.as("score_id"),
      userId: raw<number>`${users.id}`.as("user_id"),
      rank: boardRank.as("rank"),
    })
    .from(scores)
    .innerJoin(users, eq(scores.userId, users.id))
    .where(onBoard(entryId))
    .as("ranked");
  const [row] = await db.select().from(ranked).where(eq(ranked.userId, userId));
  return (row as BoardScore | undefined) ?? null;
}

/** How many players have a score on a map. */
export async function getEntryPlayerCount(entryId: number): Promise<number> {
  const [row] = await db
    .select({ n: raw<number>`count(*)::int` })
    .from(scores)
    .innerJoin(users, eq(scores.userId, users.id))
    .where(onBoard(entryId));
  return row?.n ?? 0;
}

/** Whoever holds a map's first place, or null while nobody has a score. */
export async function getEntryLeader(entryId: number): Promise<BoardScore | null> {
  const [row] = await db
    .select(boardScore)
    .from(scores)
    .innerJoin(users, eq(scores.userId, users.id))
    .where(onBoard(entryId))
    .orderBy(boardOrder)
    .limit(1);
  return row ? { ...row, rank: 1 } : null;
}

/** Whether an admin deleted this osu! score, which keeps it off the site. */
export async function isDeletedScore(osuScoreId: number | null): Promise<boolean> {
  if (osuScoreId == null) return false;
  const [row] = await db
    .select({ osuScoreId: deletedScores.osuScoreId })
    .from(deletedScores)
    .where(eq(deletedScores.osuScoreId, osuScoreId));
  return row != null;
}

/**
 * Everything a beatmap's page shows, by osu!'s own beatmap ID. One beatmap
 * can be banked under several mods, so every listed entry comes back.
 */
export async function getBeatmapPage(osuBeatmapId: number) {
  return db
    .select({
      entryId: entries.id,
      mod: entries.mod,
      tierOrder: entries.tierOrder,
      pack: packSelection,
      categories: entries.categories,
      lengthBucket: entries.lengthBucket,
      speedBucket: entries.speedBucket,
      stars: entries.stars,
      bpm: entries.bpm,
      drainSeconds: entries.drainSeconds,
      cs: entries.cs,
      ar: entries.ar,
      od: entries.od,
      judgedByName: entries.judgedByName,
      osuBeatmapId: beatmaps.osuBeatmapId,
      osuBeatmapsetId: beatmaps.osuBeatmapsetId,
      artist: beatmaps.artist,
      title: beatmaps.title,
      version: beatmaps.version,
      mapper: beatmaps.mapper,
      maxCombo: beatmaps.maxCombo,
      noteCount: beatmaps.noteCount,
      status: beatmaps.status,
    })
    .from(entries)
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .leftJoin(packs, eq(entries.packId, packs.id))
    .where(and(eq(beatmaps.osuBeatmapId, osuBeatmapId), eq(entries.isActive, true)))
    .orderBy(asc(entries.tierOrder), asc(entries.id));
}

export type BeatmapEntry = Awaited<ReturnType<typeof getBeatmapPage>>[number];

/**
 * Pack vote counts for some entries, and the player's own vote on each.
 * A stored pack counts only while it is a neighbour of the entry's, and a
 * banned player's votes don't count. Entries nobody voted on are absent.
 */
export async function getPackVotes(
  entryIds: number[],
  userId: number | null,
): Promise<Map<number, VoteTally>> {
  const out = new Map<number, VoteTally>();
  if (!entryIds.length) return out;

  const offset = raw`${entryVotes.tierOrder} - ${entries.tierOrder}`;
  const rows = await db
    .select({
      entryId: entryVotes.entryId,
      down: raw<number>`(count(*) filter (where ${offset} = -1))::int`,
      par: raw<number>`(count(*) filter (where ${offset} = 0))::int`,
      up: raw<number>`(count(*) filter (where ${offset} = 1))::int`,
      mine: raw<PackVote | null>`max(${offset}) filter (where ${entryVotes.userId} = ${userId ?? 0})`,
    })
    .from(entryVotes)
    .innerJoin(entries, eq(entryVotes.entryId, entries.id))
    .innerJoin(users, eq(entryVotes.userId, users.id))
    .where(
      and(
        inArray(entryVotes.entryId, entryIds),
        isNull(users.bannedAt),
        raw`abs(${offset}) <= 1`,
      ),
    )
    .groupBy(entryVotes.entryId);

  for (const r of rows) out.set(r.entryId, { down: r.down, par: r.par, up: r.up, mine: r.mine });
  return out;
}

/* ------------------------------------------------------------ stay votes */

/** A stay vote counts while its caster is on staff and not banned. */
const countedVoter = and(isNull(users.bannedAt), raw`cardinality(${users.roles}) > 0`);

/** Staff stay votes on each entry asked for, with names, and `userId`'s own. */
export async function getStayVotes(
  entryIds: number[],
  userId: number | null,
): Promise<Map<number, StayTally>> {
  const out = new Map<number, StayTally>();
  if (!entryIds.length) return out;

  const names = (side: boolean) =>
    raw<string[]>`coalesce(array_agg(${users.username} order by ${stayVotes.createdAt}) filter (where ${stayVotes.stay} = ${side}), '{}')`;
  const rows = await db
    .select({
      entryId: stayVotes.entryId,
      stay: names(true),
      drop: names(false),
      mine: raw<boolean | null>`bool_or(${stayVotes.stay}) filter (where ${stayVotes.userId} = ${userId ?? 0})`,
    })
    .from(stayVotes)
    .innerJoin(users, eq(stayVotes.userId, users.id))
    .where(and(inArray(stayVotes.entryId, entryIds), countedVoter))
    .groupBy(stayVotes.entryId);

  for (const r of rows) out.set(r.entryId, { stay: r.stay, drop: r.drop, mine: r.mine });
  return out;
}

/** Leaves out entries `userId` already voted on. */
const notVotedBy = (userId: number) =>
  raw`not exists (select 1 from ${stayVotes} where ${stayVotes.entryId} = ${entries.id} and ${stayVotes.userId} = ${userId})`;

/**
 * The votes page's list. With a pack, every listed ladder entry in it,
 * hardest first. Without, every listed entry staff have voted on, latest
 * vote first. `unvotedBy` drops the ones that user already voted on.
 */
export async function getVoteBoard(
  { pack, unvotedBy }: { pack?: number; unvotedBy?: number },
): Promise<BankRow[]> {
  const where = [eq(entries.isActive, true)];
  if (unvotedBy) where.push(notVotedBy(unvotedBy));

  if (pack) {
    const rows = await bankFrom()
      .where(and(...where, onLadder, eq(entries.tierOrder, pack)))
      .orderBy(desc(entries.stars), desc(entries.id));
    return shape(rows);
  }

  const voted = db
    .select({
      entryId: stayVotes.entryId,
      last: raw<Date>`max(${stayVotes.updatedAt})`.as("last"),
    })
    .from(stayVotes)
    .innerJoin(users, eq(stayVotes.userId, users.id))
    .where(countedVoter)
    .groupBy(stayVotes.entryId)
    .as("voted");
  const rows = await bankFrom()
    .innerJoin(voted, eq(voted.entryId, entries.id))
    .where(and(...where))
    .orderBy(desc(voted.last), desc(entries.id));
  return shape(rows);
}

/** Why an admin pinned an entry, who did, and when. */
export type Spotlight = { note: string | null; by: string | null; at: Date };

/** Pinned entries still listed, newest pin first. */
export async function getSpotlights(): Promise<Array<BankRow & { spotlight: Spotlight }>> {
  const rows = await db
    .select({
      ...bankSelection,
      note: spotlights.note,
      by: users.username,
      at: spotlights.createdAt,
    })
    .from(spotlights)
    .innerJoin(entries, eq(spotlights.entryId, entries.id))
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .leftJoin(packs, eq(entries.packId, packs.id))
    .leftJoin(users, eq(spotlights.byId, users.id))
    .where(eq(entries.isActive, true))
    .orderBy(desc(spotlights.createdAt));

  return rows.map(({ note, by, at, ...r }) => ({
    ...shape([r])[0],
    spotlight: { note, by, at },
  }));
}

/**
 * The votes page's figures: entries with a vote open, those leaning to go,
 * those pinned, and how many of the open or pinned ones `userId` hasn't
 * voted on.
 */
export async function getVoteStats(userId: number) {
  const [open, pinned] = await Promise.all([
    db
      .select({
        entryId: stayVotes.entryId,
        stay: raw<number>`(count(*) filter (where ${stayVotes.stay}))::int`,
        drop: raw<number>`(count(*) filter (where not ${stayVotes.stay}))::int`,
        mine: raw<boolean>`bool_or(${stayVotes.userId} = ${userId})`,
      })
      .from(stayVotes)
      .innerJoin(entries, eq(stayVotes.entryId, entries.id))
      .innerJoin(users, eq(stayVotes.userId, users.id))
      .where(and(eq(entries.isActive, true), countedVoter))
      .groupBy(stayVotes.entryId),
    db
      .select({ entryId: spotlights.entryId })
      .from(spotlights)
      .innerJoin(entries, eq(spotlights.entryId, entries.id))
      .where(eq(entries.isActive, true)),
  ]);

  const mine = new Set(open.filter((r) => r.mine).map((r) => r.entryId));
  const asked = new Set([...open.map((r) => r.entryId), ...pinned.map((r) => r.entryId)]);
  return {
    open: open.length,
    leaningDrop: open.filter((r) => r.drop > r.stay).length,
    spotlit: pinned.length,
    waiting: [...asked].filter((id) => !mine.has(id)).length,
  };
}

/* -------------------------------------------------------------- rankings */

export const RANKING_PAGE_SIZE = 50;

const rankedPlayer = {
  userId: users.id,
  osuUserId: users.osuUserId,
  username: users.username,
  avatarUrl: users.avatarUrl,
  countryCode: users.countryCode,
  look: users.look,
  exp: userLevels.exp,
  tierOrder: userLevels.tierOrder,
  progress: userLevels.progress,
};

export type RankingRow = {
  rank: number;
  userId: number;
  osuUserId: number;
  username: string;
  avatarUrl: string | null;
  countryCode: string | null;
  look: unknown;
  exp: number;
  tierOrder: number | null;
  progress: number | null;
};

/** Everyone with EXP in a scope, or in one country, banned players left out. */
const inRanking = (scope: string, country?: string | null) =>
  and(
    eq(userLevels.scope, scope),
    raw`${userLevels.exp} > 0`,
    isNull(users.bannedAt),
    country ? eq(users.countryCode, country) : undefined,
  );

/** The countries on the main leaderboard, most players first. */
export async function getRankedCountries(): Promise<Array<{ code: string; n: number }>> {
  const n = raw<number>`count(*)::int`;
  const rows = await db
    .select({ code: users.countryCode, n })
    .from(userLevels)
    .innerJoin(users, eq(users.id, userLevels.userId))
    .where(inRanking(MAIN_LEVEL))
    .groupBy(users.countryCode)
    .orderBy(desc(n), asc(users.countryCode));
  return rows.flatMap((r) => (r.code ? [{ code: r.code, n: r.n }] : []));
}

/** Text as an ilike pattern that finds it anywhere, wildcards taken literally. */
const contains = (text: string) => "%" + text.replace(/[\\%_]/g, "\\$&") + "%";

export type RankingFilter = { country?: string | null; q?: string };

/**
 * One page of the EXP leaderboard for a scope: "main" or a category label.
 * Most EXP first, then the older account. With a country, places count
 * within it; a name search keeps each player's place.
 */
export async function getRankings(scope: string, page = 1, { country, q }: RankingFilter = {}) {
  const placed = db
    .select({
      ...rankedPlayer,
      rank: raw<number>`(row_number() over (order by ${userLevels.exp} desc, ${users.id}))::int`.as("rank"),
    })
    .from(userLevels)
    .innerJoin(users, eq(users.id, userLevels.userId))
    .where(inRanking(scope, country))
    .as("placed");
  const match = q ? ilike(placed.username, contains(q)) : undefined;

  const [counted] = await db.select({ n: raw<number>`count(*)::int` }).from(placed).where(match);
  const total = counted?.n ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / RANKING_PAGE_SIZE));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), pageCount);
  const offset = (current - 1) * RANKING_PAGE_SIZE;

  const rows: RankingRow[] = total
    ? await db
        .select()
        .from(placed)
        .where(match)
        .orderBy(asc(placed.rank))
        .limit(RANKING_PAGE_SIZE)
        .offset(offset)
    : [];

  return {
    rows,
    total,
    page: current,
    pageCount,
    pageSize: RANKING_PAGE_SIZE,
  };
}

/** A player's place in a scope's leaderboard, or null while they have no EXP there or are from another country. */
export async function getRankOf(userId: number, scope: string, country?: string | null): Promise<RankingRow | null> {
  const ranked = db
    .select({
      ...rankedPlayer,
      rank: raw<number>`(row_number() over (order by ${userLevels.exp} desc, ${users.id}))::int`.as("rank"),
    })
    .from(userLevels)
    .innerJoin(users, eq(users.id, userLevels.userId))
    .where(inRanking(scope, country))
    .as("ranked");
  const [row] = await db.select().from(ranked).where(eq(ranked.userId, userId));
  return (row as RankingRow | undefined) ?? null;
}

/** Whoever leads a scope, or null while nobody has EXP in it. */
export async function getTopRanked(scope: string): Promise<RankingRow | null> {
  const [row] = await db
    .select(rankedPlayer)
    .from(userLevels)
    .innerJoin(users, eq(users.id, userLevels.userId))
    .where(inRanking(scope))
    .orderBy(desc(userLevels.exp), asc(users.id))
    .limit(1);
  return row ? { ...row, rank: 1 } : null;
}

export type PlayerTally = { clears: number; fcs: number; sss: number; ss: number; s: number };

/**
 * Every spelling of a category the bank holds, renamed labels included,
 * the way levels count them.
 */
async function categorySpellings(category: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ label: raw<string>`unnest(${entries.categories})` })
    .from(entries);
  const found = rows.map((r) => r.label).filter((l) => normalizeCategory(l) === category);
  return found.length ? found : [category];
}

/**
 * Clears, full combos and top grades for some players, on ladder maps still
 * listed. With a category, only maps in it.
 */
export async function getPlayerTallies(
  userIds: number[],
  category?: string,
): Promise<Map<number, PlayerTally>> {
  if (!userIds.length) return new Map();
  const inCategory = category
    ? arrayOverlaps(entries.categories, await categorySpellings(category))
    : undefined;
  const rows = await db
    .select({
      userId: scores.userId,
      clears: raw<number>`count(*)::int`,
      fcs: raw<number>`(count(*) filter (where ${scores.isFc}))::int`,
      sss: raw<number>`(count(*) filter (where ${scores.grade} = 'SSS'))::int`,
      ss: raw<number>`(count(*) filter (where ${scores.grade} = 'SS'))::int`,
      s: raw<number>`(count(*) filter (where ${scores.grade} = 'S'))::int`,
    })
    .from(scores)
    .innerJoin(entries, eq(scores.entryId, entries.id))
    .where(
      and(
        inArray(scores.userId, userIds),
        eq(scores.isHidden, false),
        eq(entries.isActive, true),
        onLadder,
        inCategory,
      ),
    )
    .groupBy(scores.userId);
  return new Map(rows.map(({ userId, ...t }) => [userId, t]));
}

/* -------------------------------------------------------------- top plays */

export type TopPlay = {
  rank: number;
  scoreId: number;
  userId: number;
  osuUserId: number;
  username: string;
  avatarUrl: string | null;
  countryCode: string | null;
  look: unknown;
  osuBeatmapId: number;
  title: string;
  version: string | null;
  mod: string;
  tierOrder: number;
  grade: string;
  missCount: number;
  accuracy: number | null;
  exp: number;
};

/** Visible plays on listed ladder maps by players not banned. Needs users joined. */
const onTopPlays = (category?: string[], country?: string | null) =>
  and(
    country ? eq(users.countryCode, country) : undefined,
    eq(scores.isHidden, false),
    eq(entries.isActive, true),
    onLadder,
    isNull(users.bannedAt),
    category ? arrayOverlaps(entries.categories, category) : undefined,
  );

/** byWorth in SQL: EXP, then the misscount, then the older score. */
export const worthOrder = [raw`${scores.exp} desc nulls last`, asc(scores.missCount), asc(scores.id)];

/** Plays ranked above this one under worthOrder. */
const aheadOf = (p: { exp: number; missCount: number; scoreId: number }) =>
  or(
    gt(scores.exp, p.exp),
    and(eq(scores.exp, p.exp), lt(scores.missCount, p.missCount)),
    and(eq(scores.exp, p.exp), eq(scores.missCount, p.missCount), lt(scores.id, p.scoreId)),
  );

/** The top plays board's rows, with each play's stored EXP. */
const topPlaysFrom = () =>
  db
    .select({
      scoreId: scores.id,
      userId: users.id,
      osuUserId: users.osuUserId,
      username: users.username,
      avatarUrl: users.avatarUrl,
      countryCode: users.countryCode,
      look: users.look,
      osuBeatmapId: beatmaps.osuBeatmapId,
      title: beatmaps.title,
      version: beatmaps.version,
      mod: entries.mod,
      tierOrder: entries.tierOrder,
      grade: scores.grade,
      missCount: scores.missCount,
      accuracy: scores.accuracy,
      exp: scores.exp,
    })
    .from(scores)
    .innerJoin(entries, eq(scores.entryId, entries.id))
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .innerJoin(users, eq(scores.userId, users.id));

/** Plays counted under a top plays filter. */
async function countTopPlays(where: SQL | undefined): Promise<number> {
  const [row] = await db
    .select({ n: raw<number>`count(*)::int` })
    .from(scores)
    .innerJoin(entries, eq(scores.entryId, entries.id))
    .innerJoin(users, eq(scores.userId, users.id))
    .where(where);
  return row?.n ?? 0;
}

/**
 * One page of the top plays board, most EXP first under worthOrder, read
 * from the EXP refreshProgress stores on each score. With a category, only
 * plays on its maps, and with a country, only by its players. `userId` also returns that player's best play and its
 * place.
 */
export async function getTopPlays(
  category: string | null,
  page = 1,
  userId: number | null = null,
  country: string | null = null,
) {
  const where = and(
    onTopPlays(category ? await categorySpellings(category) : undefined, country),
    raw`${scores.exp} > 0`,
  );

  const total = await countTopPlays(where);
  const pageCount = Math.max(1, Math.ceil(total / RANKING_PAGE_SIZE));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), pageCount);
  const offset = (current - 1) * RANKING_PAGE_SIZE;

  const [shown, [best]] = await Promise.all([
    total
      ? topPlaysFrom().where(where).orderBy(...worthOrder).limit(RANKING_PAGE_SIZE).offset(offset)
      : [],
    userId != null
      ? topPlaysFrom().where(and(where, eq(scores.userId, userId))).orderBy(...worthOrder).limit(1)
      : [],
  ]);
  const view = (r: (typeof shown)[number], rank: number): TopPlay => ({ ...r, exp: r.exp ?? 0, rank });

  return {
    rows: shown.map((r, i) => view(r, offset + i + 1)),
    mine: best
      ? view(best, (await countTopPlays(and(where, aheadOf({ ...best, exp: best.exp ?? 0 })))) + 1)
      : null,
    total,
    page: current,
    pageCount,
    pageSize: RANKING_PAGE_SIZE,
  };
}

/* ----------------------------------------------------------- pack boards */

export type PackRankingRow = PackStanding & {
  osuUserId: number;
  username: string;
  avatarUrl: string | null;
  countryCode: string | null;
};

/**
 * A special pack's board, most EXP first: visible scores on its listed maps
 * by players not banned. Worked out on each read, since a pack holds few maps.
 */
export async function getPackStandings(packId: number): Promise<PackRankingRow[]> {
  const rows = await db
    .select({
      userId: users.id,
      osuUserId: users.osuUserId,
      username: users.username,
      avatarUrl: users.avatarUrl,
      countryCode: users.countryCode,
      tierOrder: entries.tierOrder,
      grade: scores.grade,
      missCount: scores.missCount,
      accuracy: scores.accuracy,
      isFc: scores.isFc,
      noteCount: beatmaps.noteCount,
    })
    .from(scores)
    .innerJoin(users, eq(scores.userId, users.id))
    .innerJoin(entries, eq(scores.entryId, entries.id))
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .where(
      and(
        eq(entries.packId, packId),
        eq(entries.isActive, true),
        eq(scores.isHidden, false),
        isNull(users.bannedAt),
      ),
    );
  const who = new Map(rows.map((r) => [r.userId, r]));
  return packStandings(rows).map((s) => {
    const p = who.get(s.userId)!;
    return {
      ...s,
      osuUserId: p.osuUserId,
      username: p.username,
      avatarUrl: p.avatarUrl,
      countryCode: p.countryCode,
    };
  });
}

/** A player's scores in a special pack, by entry. */
export async function getPackScoresOf(packId: number, userId: number) {
  const rows = await db
    .select({
      entryId: scores.entryId,
      tierOrder: entries.tierOrder,
      grade: scores.grade,
      missCount: scores.missCount,
      accuracy: scores.accuracy,
      noteCount: beatmaps.noteCount,
    })
    .from(scores)
    .innerJoin(entries, eq(scores.entryId, entries.id))
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .where(
      and(
        eq(entries.packId, packId),
        eq(scores.userId, userId),
        eq(scores.isHidden, false),
      ),
    );
  return new Map(rows.map((r) => [r.entryId, r]));
}
