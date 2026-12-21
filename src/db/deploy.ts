/**
 * Brings the database up to this build, as the compose migrate service or
 * npm run db:deploy. Every step is safe to repeat:
 *
 *   1. New migrations, in one transaction.
 *   2. The grade table, refreshed from the code.
 *   3. The sheet's maps, into an empty bank only.
 *   4. Missing note counts, and entries folded by mod.
 *   5. Scores played under other mods than their entry's, moved or deleted.
 *   6. Scores played with a refused mod such as No Fail, deleted once.
 *   7. Zero miss plays, read again once under a new full combo rule.
 *   8. Levels, where the rules or the players above changed.
 *   9. Play EXP, for players with a score that has none stored.
 *  10. The points launch gift, and each player's pack so far, once.
 *  11. The play and level history, started from what is stored, once.
 */
import "./env";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { and, eq, inArray, isNotNull, isNull, sql as raw } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { db, sql } from "@/lib/db";
import {
  auditLog, entries, levelHistory, playHistory, pointEntries, scores, siteConfig, userLevels,
} from "@/lib/schema";
import { MAIN_LEVEL } from "@/lib/levels";
import { launchPoints } from "@/lib/points";
import { clearOffModScores, rebuildLevelsIfRulesChanged, refreshProgress } from "@/lib/osu/sync";
import { fetchScore, toPlay, type OsuScore } from "@/lib/osu/client";
import { gradeFor, gradeRank, GRADE_RULES } from "@/lib/grading";
import { refusedMod } from "@/lib/mods";
import {
  backfillNoteCounts, mergeLooseModEntries, seedGradeRules, seedSheet, seedSiteConfig,
} from "./seeding";

const MIGRATIONS = fileURLToPath(new URL("./migrations", import.meta.url));

type Journal = { entries: Array<{ tag: string; when: number }> };

/**
 * Marks the first migration applied on a database built with db:push, which
 * has the tables but no history. An empty history table counts as none,
 * since drizzle-kit creates it before it runs anything.
 */
async function adoptPushedDatabase(): Promise<boolean> {
  const [state] = await sql`
    select to_regclass('public.users') is not null as has_tables,
           to_regclass('drizzle.__drizzle_migrations') is not null as has_history_table`;
  if (!state.has_tables) return false;
  if (state.has_history_table) {
    const [{ n }] = await sql`select count(*)::int as n from drizzle.__drizzle_migrations`;
    if (n > 0) return false;
  }

  const journal = JSON.parse(
    readFileSync(MIGRATIONS + "/meta/_journal.json", "utf8"),
  ) as Journal;
  const first = journal.entries[0];
  const hash = createHash("sha256")
    .update(readFileSync(MIGRATIONS + "/" + first.tag + ".sql", "utf8"))
    .digest("hex");

  await sql.begin(async (tx) => {
    await tx`create schema if not exists drizzle`;
    await tx`
      create table if not exists drizzle.__drizzle_migrations (
        id serial primary key, hash text not null, created_at bigint
      )`;
    await tx`
      insert into drizzle.__drizzle_migrations (hash, created_at)
      values (${hash}, ${first.when})`;
  });
  return true;
}

/** Where the full combo rule the stored plays were read under is kept. */
const FC_RULE_KEY = "fc_rule";
const FC_RULE = "dropped slider ends count";

/**
 * Asks osu! again about every stored zero miss play that isn't a full
 * combo, once per FC_RULE, and regrades the ones that now are. Returns the
 * players whose grades moved.
 */
async function recheckFullCombos(): Promise<number[]> {
  const [stored] = await db
    .select({ value: siteConfig.value })
    .from(siteConfig)
    .where(eq(siteConfig.key, FC_RULE_KEY));
  if (stored?.value === FC_RULE) return [];

  const rows = await db
    .select({ id: scores.id, userId: scores.userId, osuScoreId: scores.osuScoreId })
    .from(scores)
    .where(and(eq(scores.missCount, 0), eq(scores.isFc, false), isNotNull(scores.osuScoreId)));

  const moved = new Set<number>();
  for (const r of rows) {
    let score: OsuScore | null;
    try {
      score = await fetchScore({ id: r.osuScoreId!, ruleset: null });
    } catch (e) {
      console.warn("Full combos not all rechecked, trying again next deploy: " + (e instanceof Error ? e.message : e));
      return [...moved];
    }
    if (!score) continue;
    const play = toPlay(score);
    if (!play.isFc) continue;
    const grade = gradeFor(play, GRADE_RULES);
    await db
      .update(scores)
      .set({ isFc: true, isPerfect: play.isPerfect, grade, gradeRank: gradeRank(grade, GRADE_RULES) })
      .where(eq(scores.id, r.id));
    moved.add(r.userId);
  }

  await db
    .insert(siteConfig)
    .values({ key: FC_RULE_KEY, value: FC_RULE })
    .onConflictDoUpdate({ target: siteConfig.key, set: { value: FC_RULE, updatedAt: new Date() } });
  console.log("Rechecked " + rows.length + " zero miss plays, " + moved.size + " players gained a full combo");
  return [...moved];
}

/** Where the refused mods the stored plays were checked against are kept. */
const MOD_RULE_KEY = "mod_rule";
const MOD_RULE = "NF RX AP DA AT CP refused";

/**
 * Asks osu! again about every stored play, once per MOD_RULE, and deletes
 * the ones played with a mod that doesn't count. Returns the players whose
 * scores went.
 */
async function clearRefusedScores(): Promise<number[]> {
  const [stored] = await db
    .select({ value: siteConfig.value })
    .from(siteConfig)
    .where(eq(siteConfig.key, MOD_RULE_KEY));
  if (stored?.value === MOD_RULE) return [];

  const rows = await db
    .select({ id: scores.id, userId: scores.userId, osuScoreId: scores.osuScoreId })
    .from(scores)
    .where(isNotNull(scores.osuScoreId));

  const gone: Array<{ userId: number; osuScoreId: number | null; mod: string }> = [];
  let checked = 0;
  for (const r of rows) {
    let score: OsuScore | null;
    try {
      score = await fetchScore({ id: r.osuScoreId!, ruleset: null });
    } catch (e) {
      console.warn("Refused mods not all checked, trying again next deploy: " + (e instanceof Error ? e.message : e));
      break;
    }
    checked += 1;
    const mod = score ? refusedMod(score.mods) : null;
    if (!mod) continue;
    await db.delete(scores).where(eq(scores.id, r.id));
    gone.push({ userId: r.userId, osuScoreId: r.osuScoreId, mod });
  }

  if (gone.length) {
    await db.insert(auditLog).values({
      actorName: "deploy",
      action: "scores.refused",
      entityType: "score",
      entityId: null,
      detail: gone,
    });
  }
  if (checked === rows.length) {
    await db
      .insert(siteConfig)
      .values({ key: MOD_RULE_KEY, value: MOD_RULE })
      .onConflictDoUpdate({ target: siteConfig.key, set: { value: MOD_RULE, updatedAt: new Date() } });
    console.log("Checked " + rows.length + " plays for refused mods, deleted " + gone.length);
  }
  return [...new Set(gone.map((g) => g.userId))];
}

/** Where the points launch is marked done. */
const POINTS_KEY = "points_launch";

/**
 * Once: gives every player with scores 10 points a map, and counts the pack
 * they are on as reached, so only a higher one pays.
 */
async function giveLaunchPoints() {
  const [done] = await db
    .select({ value: siteConfig.value })
    .from(siteConfig)
    .where(eq(siteConfig.key, POINTS_KEY));
  if (done) return;

  const counts = await db
    .select({ userId: scores.userId, n: raw<number>`count(*)::int` })
    .from(scores)
    .groupBy(scores.userId);
  const gifts = counts
    .map((c) => ({ userId: c.userId, key: "launch", amount: launchPoints(c.n) }))
    .filter((g) => g.amount > 0);
  const packs = (
    await db
      .select({ userId: userLevels.userId, tierOrder: userLevels.tierOrder })
      .from(userLevels)
      .where(eq(userLevels.scope, MAIN_LEVEL))
  )
    .filter((p) => p.tierOrder != null)
    .map((p) => ({ userId: p.userId, key: "pack:" + p.tierOrder, amount: 0 }));

  const rows = [...gifts, ...packs];
  for (let i = 0; i < rows.length; i += 500) {
    await db.insert(pointEntries).values(rows.slice(i, i + 500)).onConflictDoNothing();
  }
  await db.insert(siteConfig).values({ key: POINTS_KEY, value: "given" }).onConflictDoNothing();
  console.log("Gave the points launch gift to " + gifts.length + " players");
}

/** Where the histories are marked started. */
const HISTORY_KEY = "history_start";

/**
 * Once: puts every stored score in the play history, and starts the level
 * history from the logged level changes and the levels as they stand.
 */
async function startHistory() {
  const [done] = await db
    .select({ value: siteConfig.value })
    .from(siteConfig)
    .where(eq(siteConfig.key, HISTORY_KEY));
  if (done) return;

  await db.execute(raw`
    insert into ${playHistory}
      (osu_score_id, user_id, entry_id, passed, completion, miss_count, accuracy, max_combo,
       is_fc, is_perfect, mods, grade, grade_rank, played_at)
    select osu_score_id, user_id, entry_id, true, 100, miss_count, accuracy, max_combo,
       is_fc, is_perfect, mods, grade, grade_rank, coalesce(played_at, created_at)
    from ${scores}
    where osu_score_id is not null and not is_hidden
    on conflict do nothing`);
  await db.execute(raw`
    insert into ${levelHistory} (user_id, scope, day, exp, tier_order, progress)
    select distinct on (c.user_id, l.key, day)
      c.user_id, l.key, (c.created_at at time zone 'UTC')::date as day,
      (l.value->>'exp')::float8::int, (l.value->>'tierOrder')::int, (l.value->>'progress')::int
    from level_changes c, jsonb_each(c.after) l
    order by c.user_id, l.key, day, c.created_at desc, c.id desc
    on conflict do nothing`);
  await db.execute(raw`
    insert into ${levelHistory} (user_id, scope, day, exp, tier_order, progress)
    select user_id, scope, (now() at time zone 'UTC')::date, exp, tier_order, progress
    from ${userLevels}
    on conflict do nothing`);
  await db.insert(siteConfig).values({ key: HISTORY_KEY, value: "started" }).onConflictDoNothing();
  console.log("Started the play and level history");
}

async function main() {
  if (await adoptPushedDatabase()) {
    console.log("Built with db:push before migrations were tracked; took it from there");
  }
  await migrate(db, { migrationsFolder: MIGRATIONS });
  console.log("Migrations up to date");

  await seedGradeRules();
  await seedSiteConfig();

  const [{ n }] = await db.select({ n: raw<number>`count(*)::int` }).from(entries);
  if (n === 0) {
    console.log("Empty bank, seeding the sheet's maps");
    await seedSheet();
  }

  const filled = await backfillNoteCounts();
  if (filled.length) console.log("Note counts filled for " + filled.length + " maps");

  const remoded = await mergeLooseModEntries();

  const cleared = await clearOffModScores();
  if (cleared.length) {
    await db.insert(auditLog).values({
      actorName: "deploy",
      action: "scores.clear",
      entityType: "score",
      entityId: null,
      detail: cleared,
    });
    console.log("Took " + cleared.length + " scores off entries under other mods");
  }

  const refused = await clearRefusedScores();
  const regraded = await recheckFullCombos();

  // The previous build's app keeps running until this finishes, so a player
  // it syncs in the meantime is recomputed under the old rules. Their next
  // imported score puts that right.
  const levels = await rebuildLevelsIfRulesChanged();
  console.log(
    levels.rebuilt
      ? "Level rules changed, recomputed " + levels.players + " players"
      : "Level rules unchanged",
  );

  // A count, a merge, a cleared score or a regrade changes what those plays
  // are worth.
  const moved = [...remoded, ...cleared.map((s) => s.userId), ...refused, ...regraded];
  if (!levels.rebuilt && (filled.length || moved.length)) {
    const onFilled = filled.length
      ? await db
          .selectDistinct({ userId: scores.userId })
          .from(scores)
          .innerJoin(entries, eq(scores.entryId, entries.id))
          .where(inArray(entries.beatmapId, filled))
      : [];
    const players = new Set([...onFilled.map((p) => p.userId), ...moved]);
    for (const userId of players) await refreshProgress(userId, { kind: "recheck" });
    console.log("Recomputed " + players.size + " players on those maps");
  }

  const unpriced = await db
    .selectDistinct({ userId: scores.userId })
    .from(scores)
    .where(isNull(scores.exp));
  for (const p of unpriced) await refreshProgress(p.userId);
  if (unpriced.length) console.log("Stored play EXP for " + unpriced.length + " players");

  await giveLaunchPoints();
  await startHistory();

  await sql.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
