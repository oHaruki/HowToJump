import {
  pgTable, serial, integer, bigint, text, varchar, boolean, timestamp,
  doublePrecision, numeric, jsonb, uniqueIndex, index, primaryKey, date,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { Look } from "@/lib/cosmetics";

/* ------------------------------------------------------------------ users */

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    osuUserId: bigint("osu_user_id", { mode: "number" }).notNull(),
    username: varchar("username", { length: 64 }).notNull(),
    avatarUrl: text("avatar_url"),
    countryCode: varchar("country_code", { length: 4 }),
    globalRank: integer("global_rank"),
    /** Unused: a user's roles are in roles. */
    role: varchar("role", { length: 16 }).notNull().default("user"),
    /** Every role a user holds: "helper", "admin" or a custom role's key. None for a player. */
    roles: text("roles").array().notNull().default(sql`'{}'`),
    syncEnabled: boolean("sync_enabled").notNull().default(true),
    /** Newest play seen, fails included. Tells a sync whether a play arrived. */
    lastPlayedAt: timestamp("last_played_at", { withTimezone: true }),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    /** osu!'s own play count. A rise between checks makes a player due a sync. */
    osuPlayCount: integer("osu_play_count"),
    playCountCheckedAt: timestamp("play_count_checked_at", { withTimezone: true }),
    /** The levels as the player last saw them, and when. */
    progressSeen: jsonb("progress_seen").$type<Record<string, unknown>>(),
    progressSeenAt: timestamp("progress_seen_at", { withTimezone: true }),
    /** When the player last opened the bell. */
    changesSeenAt: timestamp("changes_seen_at", { withTimezone: true }),
    /** When the player last opened the rivals page. */
    rivalsSeenAt: timestamp("rivals_seen_at", { withTimezone: true }),
    bannedAt: timestamp("banned_at", { withTimezone: true }),
    /** The links a staff member shows on the team page, beside their osu! profile. */
    socialLinks: text("social_links").array().notNull().default(sql`'{}'`),
    /** The shop items the player has equipped, as a Look. */
    look: jsonb("look").$type<Look>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("users_osu_user_id_idx").on(t.osuUserId),
    index("users_role_idx").on(t.role),
    index("users_sync_idx").on(t.syncEnabled, t.lastSyncedAt),
  ],
);

/** The players someone picked to beat. One way: the rival doesn't confirm. */
export const rivals = pgTable(
  "rivals",
  {
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    rivalId: integer("rival_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.rivalId] })],
);

/**
 * Roles an admin made, beside the built in Admin and Helper. A member's
 * users.roles holds "custom:" and the role's id.
 */
export const roles = pgTable(
  "roles",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 32 }).notNull(),
    permissions: text("permissions").array().notNull().default(sql`'{}'`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("roles_name_idx").on(sql`lower(${t.name})`)],
);

/* -------------------------------------------------------------- beatmaps */

/** Metadata cached from the osu! API, keyed by difficulty ID. */
export const beatmaps = pgTable(
  "beatmaps",
  {
    id: serial("id").primaryKey(),
    osuBeatmapId: bigint("osu_beatmap_id", { mode: "number" }).notNull(),
    osuBeatmapsetId: bigint("osu_beatmapset_id", { mode: "number" }),
    artist: text("artist"),
    title: text("title").notNull(),
    version: text("version"),
    /** Difficulty owner, which differs from the set host on guest diffs. */
    mapper: text("mapper"),
    mapperUserId: bigint("mapper_user_id", { mode: "number" }),
    stars: doublePrecision("stars"),
    bpm: doublePrecision("bpm"),
    drainSeconds: integer("drain_seconds"),
    totalSeconds: integer("total_seconds"),
    cs: doublePrecision("cs"),
    ar: doublePrecision("ar"),
    od: doublePrecision("od"),
    hp: doublePrecision("hp"),
    maxCombo: integer("max_combo"),
    /** Circles, sliders and spinners, which set what a miss costs in EXP. */
    noteCount: integer("note_count"),
    /** ranked | loved | graveyard | qualified | wip | pending */
    status: varchar("status", { length: 24 }),
    coverUrl: text("cover_url"),
    cardUrl: text("card_url"),
    listUrl: text("list_url"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("beatmaps_osu_id_idx").on(t.osuBeatmapId)],
);

/* ----------------------------------------------------------- special packs */

/**
 * Packs an admin made beside the ladder. Their maps are judged into a
 * ladder pack like any other, but their EXP counts toward no level, only
 * toward the special pack's own board.
 */
export const packs = pgTable(
  "packs",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 40 }).notNull(),
    /** "#rrggbb". */
    color: varchar("color", { length: 7 }).notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("packs_name_idx").on(sql`lower(${t.name})`)],
);

/* ------------------------------------------------------------ bank entries */

/** One row is a beatmap under a specific mod, with its own pack and board. */
export const entries = pgTable(
  "entries",
  {
    id: serial("id").primaryKey(),
    beatmapId: integer("beatmap_id").notNull().references(() => beatmaps.id, { onDelete: "cascade" }),
    /** Canonical mod string, "NM" when nomod. */
    mod: varchar("mod", { length: 16 }).notNull().default("NM"),
    tierOrder: integer("tier_order").notNull(),
    /** A special pack, which takes the map off the ladder. */
    packId: integer("pack_id").references(() => packs.id, { onDelete: "cascade" }),
    /** One map can train more than one skill, so it can sit in several. */
    categories: varchar("categories", { length: 48 }).array().notNull().default(sql`'{}'`),
    lengthBucket: varchar("length_bucket", { length: 24 }),
    speedBucket: varchar("speed_bucket", { length: 24 }),
    /** Mod-adjusted values, which differ from the beatmap's nomod numbers. */
    stars: doublePrecision("stars"),
    bpm: doublePrecision("bpm"),
    drainSeconds: integer("drain_seconds"),
    cs: doublePrecision("cs"),
    ar: doublePrecision("ar"),
    od: doublePrecision("od"),
    customBgUrl: text("custom_bg_url"),
    notes: text("notes"),
    judgedById: integer("judged_by_id").references(() => users.id),
    judgedByName: varchar("judged_by_name", { length: 64 }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("entries_beatmap_mod_idx").on(t.beatmapId, t.mod),
    index("entries_tier_idx").on(t.tierOrder),
    index("entries_categories_idx").using("gin", t.categories),
    index("entries_active_idx").on(t.isActive),
    /* Covers the public bank: the sort index for pack-then-stars paging,
       the other two for the dropdowns that narrow it. */
    index("entries_bank_sort_idx").on(t.isActive, t.tierOrder, t.stars),
    index("entries_bank_mod_idx").on(t.isActive, t.mod),
    index("entries_bank_pacing_idx").on(t.isActive, t.lengthBucket, t.speedBucket),
    index("entries_pack_idx").on(t.packId),
  ],
);

/* ------------------------------------------------------------- pack votes */

/**
 * Players' calls on an entry's pack. The pack picked is stored rather than
 * up or down, so the counts still read right after staff move the entry.
 */
export const entryVotes = pgTable(
  "entry_votes",
  {
    entryId: integer("entry_id").notNull().references(() => entries.id, { onDelete: "cascade" }),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The pack the player thinks the entry belongs in. */
    tierOrder: integer("tier_order").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.entryId, t.userId] })],
);

/* ------------------------------------------------------------- stay votes */

/** Staff calls on whether an entry stays in its pack or moves to its Deleted pack. */
export const stayVotes = pgTable(
  "stay_votes",
  {
    entryId: integer("entry_id").notNull().references(() => entries.id, { onDelete: "cascade" }),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** True to keep the entry where it is, false to take it out. */
    stay: boolean("stay").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.entryId, t.userId] })],
);

/** The map of the day, one row per UTC day. */
export const dailyMaps = pgTable(
  "daily_maps",
  {
    /** "YYYY-MM-DD", UTC. */
    day: date("day", { mode: "string" }).primaryKey(),
    entryId: integer("entry_id").notNull().references(() => entries.id, { onDelete: "cascade" }),
    /** The admin who set the day, null when the daily pick chose it. */
    byId: integer("by_id").references(() => users.id, { onDelete: "set null" }),
    /** When the day's result went to Discord. */
    announcedAt: timestamp("announced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("daily_maps_entry_idx").on(t.entryId)],
);

/** Entries an admin pinned to the top of the staff votes page. */
export const spotlights = pgTable("spotlights", {
  entryId: integer("entry_id")
    .primaryKey()
    .references(() => entries.id, { onDelete: "cascade" }),
  /** Why it is pinned, in a line. */
  note: text("note"),
  byId: integer("by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/* -------------------------------------------------------------- suggestions */

export const suggestionBatches = pgTable("suggestion_batches", {
  id: serial("id").primaryKey(),
  createdById: integer("created_by_id").references(() => users.id),
  /** paste | upload | link */
  source: varchar("source", { length: 24 }).notNull().default("paste"),
  rowCount: integer("row_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const suggestions = pgTable(
  "suggestions",
  {
    id: serial("id").primaryKey(),
    batchId: integer("batch_id").references(() => suggestionBatches.id, { onDelete: "cascade" }),
    submittedById: integer("submitted_by_id").references(() => users.id),
    /** pending | approved | rejected | duplicate */
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    osuBeatmapId: bigint("osu_beatmap_id", { mode: "number" }).notNull(),
    osuBeatmapsetId: bigint("osu_beatmapset_id", { mode: "number" }),
    rawLink: text("raw_link"),
    /** The pasted row kept verbatim, for the audit trail. */
    rawPayload: jsonb("raw_payload"),
    title: text("title"),
    version: text("version"),
    mapper: text("mapper"),
    mod: varchar("mod", { length: 16 }).notNull().default("NM"),
    proposedTierOrder: integer("proposed_tier_order"),
    proposedCategories: varchar("proposed_categories", { length: 48 }).array().notNull().default(sql`'{}'`),
    proposedLength: varchar("proposed_length", { length: 24 }),
    proposedSpeed: varchar("proposed_speed", { length: 24 }),
    stars: doublePrecision("stars"),
    bpm: doublePrecision("bpm"),
    drainSeconds: integer("drain_seconds"),
    cs: doublePrecision("cs"),
    ar: doublePrecision("ar"),
    od: doublePrecision("od"),
    reviewerId: integer("reviewer_id").references(() => users.id),
    reviewNote: text("review_note"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("suggestions_status_idx").on(t.status),
    index("suggestions_batch_idx").on(t.batchId),
    index("suggestions_map_mod_idx").on(t.osuBeatmapId, t.mod),
  ],
);

/** Helpers can vote a pack, so placement is a consensus rather than one call. */
export const suggestionVotes = pgTable(
  "suggestion_votes",
  {
    suggestionId: integer("suggestion_id").notNull().references(() => suggestions.id, { onDelete: "cascade" }),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    vote: integer("vote").notNull().default(1),
    proposedTierOrder: integer("proposed_tier_order"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.suggestionId, t.userId] })],
);

/* ------------------------------------------------------------------ scores */

export const scores = pgTable(
  "scores",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    entryId: integer("entry_id").notNull().references(() => entries.id, { onDelete: "cascade" }),
    /** osu!'s own score ID. The idempotency key that makes re-syncing safe. */
    osuScoreId: bigint("osu_score_id", { mode: "number" }),
    missCount: integer("miss_count").notNull().default(0),
    accuracy: doublePrecision("accuracy"),
    maxCombo: integer("max_combo"),
    isFc: boolean("is_fc").notNull().default(false),
    isPerfect: boolean("is_perfect").notNull().default(false),
    mods: varchar("mods", { length: 32 }).notNull().default("NM"),
    grade: varchar("grade", { length: 8 }).notNull(),
    gradeRank: integer("grade_rank").notNull(),
    /** osu_api | staff */
    source: varchar("source", { length: 16 }).notNull().default("osu_api"),
    isHidden: boolean("is_hidden").notNull().default(false),
    hiddenById: integer("hidden_by_id").references(() => users.id),
    hiddenReason: text("hidden_reason"),
    playedAt: timestamp("played_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** When this result landed: first import, or the last time it improved. */
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
    /** What the play is worth under playExp, written by refreshProgress. Null until then. */
    exp: doublePrecision("exp"),
  },
  (t) => [
    uniqueIndex("scores_osu_score_id_idx").on(t.osuScoreId),
    uniqueIndex("scores_user_entry_idx").on(t.userId, t.entryId),
    index("scores_entry_rank_idx").on(t.entryId, t.gradeRank),
    index("scores_user_idx").on(t.userId),
    /* The top plays board's order. */
    index("scores_worth_idx").on(t.exp.desc(), t.missCount, t.id),
  ],
);

/**
 * Every play the sync read on a listed entry, fails included, one row per
 * osu! score. scores holds only the best of them.
 */
export const playHistory = pgTable(
  "play_history",
  {
    osuScoreId: bigint("osu_score_id", { mode: "number" }).primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    entryId: integer("entry_id").notNull().references(() => entries.id, { onDelete: "cascade" }),
    passed: boolean("passed").notNull(),
    /** How much of the map the play got through, in percent, when osu! says. */
    completion: doublePrecision("completion"),
    missCount: integer("miss_count").notNull(),
    accuracy: doublePrecision("accuracy"),
    maxCombo: integer("max_combo"),
    isFc: boolean("is_fc").notNull().default(false),
    isPerfect: boolean("is_perfect").notNull().default(false),
    mods: varchar("mods", { length: 32 }).notNull(),
    /** Null for a fail. */
    grade: varchar("grade", { length: 8 }),
    gradeRank: integer("grade_rank"),
    playedAt: timestamp("played_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("play_history_user_entry_idx").on(t.userId, t.entryId, t.playedAt),
    index("play_history_entry_played_idx").on(t.entryId, t.playedAt),
  ],
);

/** osu! scores an admin deleted, so neither the sync nor a link brings one back. */
export const deletedScores = pgTable("deleted_scores", {
  osuScoreId: bigint("osu_score_id", { mode: "number" }).primaryKey(),
  deletedById: integer("deleted_by_id").references(() => users.id),
  deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Rollup refreshed on score import so pages never aggregate per request. */
export const userTierProgress = pgTable(
  "user_tier_progress",
  {
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tierOrder: integer("tier_order").notNull(),
    entriesTotal: integer("entries_total").notNull().default(0),
    entriesCleared: integer("entries_cleared").notNull().default(0),
    bestGradeRank: integer("best_grade_rank"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.tierOrder] })],
);

/** Skill levels, one row per category plus "main". */
export const userLevels = pgTable(
  "user_levels",
  {
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** A category label, or "main" for the combined level. */
    scope: varchar("scope", { length: 48 }).notNull(),
    exp: integer("exp").notNull().default(0),
    /** Null below Stone. */
    tierOrder: integer("tier_order"),
    /** 0 to 99 toward the next pack; null at the top. */
    progress: integer("progress"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.scope] }),
    /* The leaderboard's order, and the one a profile's place is read from.
       Descending, since every reader wants the top. */
    index("user_levels_rank_idx").on(t.scope, t.exp.desc()),
  ],
);

/** Each level as it stood at the end of a UTC day, kept for days it was recomputed. */
export const levelHistory = pgTable(
  "level_history",
  {
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** A category label, or "main" for the combined level. */
    scope: varchar("scope", { length: 48 }).notNull(),
    day: date("day", { mode: "string" }).notNull(),
    exp: integer("exp").notNull(),
    tierOrder: integer("tier_order"),
    progress: integer("progress"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.scope, t.day] })],
);

/**
 * A player's levels moved by something other than their own play: staff
 * re-judging a map they played, a score taken off, or new EXP rules. Holds
 * the levels before and after.
 */
export const levelChanges = pgTable(
  "level_changes",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    entryId: integer("entry_id").references(() => entries.id, { onDelete: "set null" }),
    /** entry | score | rules | recheck */
    kind: varchar("kind", { length: 16 }).notNull(),
    /** What changed on the map, as a ChangeDetail. */
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    before: jsonb("before").notNull().$type<Record<string, unknown>>(),
    after: jsonb("after").notNull().$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("level_changes_user_idx").on(t.userId, t.createdAt)],
);

/* ------------------------------------------------------------------ points */

/**
 * Every point a player earned or spent, one row each. The key names what the
 * row is for, such as "play:<osu score id>" or "buy:<item>", and is unique per
 * player, so nothing pays or charges twice.
 */
export const pointEntries = pgTable(
  "point_entries",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 64 }).notNull(),
    amount: integer("amount").notNull(),
    /** The day a play-based row counts toward, in UTC. */
    day: date("day", { mode: "string" }),
    entryId: integer("entry_id").references(() => entries.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("point_entries_user_key_idx").on(t.userId, t.key),
    index("point_entries_user_day_idx").on(t.userId, t.day),
  ],
);

/* ------------------------------------------------------------------ config */

export const gradeRules = pgTable("grade_rules", {
  id: serial("id").primaryKey(),
  grade: varchar("grade", { length: 8 }).notNull(),
  sortOrder: integer("sort_order").notNull(),
  label: varchar("label", { length: 64 }).notNull(),
  minMiss: integer("min_miss"),
  maxMiss: integer("max_miss"),
  requiresFc: boolean("requires_fc").notNull().default(false),
  requiresPerfect: boolean("requires_perfect").notNull().default(false),
  /** Share of a map's pack EXP the grade earns, as a percentage. Fractional. */
  expPercent: numeric("exp_percent", { precision: 6, scale: 3, mode: "number" })
    .notNull()
    .default(0),
});

/** Editable site copy, so the rules page is not hardcoded. */
export const siteConfig = pgTable("site_config", {
  key: varchar("key", { length: 64 }).primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const syncRuns = pgTable(
  "sync_runs",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    playsSeen: integer("plays_seen").notNull().default(0),
    playsMatched: integer("plays_matched").notNull().default(0),
    scoresImported: integer("scores_imported").notNull().default(0),
    error: text("error"),
  },
  (t) => [index("sync_runs_started_idx").on(t.startedAt)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    actorId: integer("actor_id").references(() => users.id),
    actorName: varchar("actor_name", { length: 64 }),
    action: varchar("action", { length: 64 }).notNull(),
    entityType: varchar("entity_type", { length: 32 }),
    entityId: integer("entity_id"),
    detail: jsonb("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_created_idx").on(t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Beatmap = typeof beatmaps.$inferSelect;
export type Pack = typeof packs.$inferSelect;
export type Entry = typeof entries.$inferSelect;
export type Suggestion = typeof suggestions.$inferSelect;
export type Score = typeof scores.$inferSelect;
