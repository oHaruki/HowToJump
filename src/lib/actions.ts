"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, or, sql as rawSql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  auditLog, beatmaps, dailyMaps, deletedScores, entries, entryVotes, packs, playHistory, roles, scores,
  siteConfig, spotlights, stayVotes, suggestionBatches, suggestions, users, type Suggestion,
} from "@/lib/schema";
import { auth, requireAdmin, requirePermission, requireTeamMember } from "@/lib/auth";
import {
  fetchBeatmaps, fetchStarRating, fetchUser, type BeatmapFacts,
} from "@/lib/osu/client";
import {
  backfillScore, clearOffModScores, cooldownLeft, refreshEntryPlayers, refreshProgress, syncUser,
} from "@/lib/osu/sync";
import { parseScoreLink } from "@/lib/osu/backfill";
import { modAcronyms, normalizeMod } from "@/lib/mods";
import { MAX_LINKS, normalizeLink } from "@/lib/links";
import {
  PERMISSIONS, PLAYER, customRoleId, customRoleKey, roleNameProblem, type Permission,
} from "@/lib/roles";
import {
  CATEGORIES, normalizeCategories, normalizeLength, normalizeSpeed, tierByName, tierByOrder,
} from "@/lib/tiers";
import { deletedPackName, packColor, packDescription, packNameProblem } from "@/lib/packs";
import { applyMod, lengthBucketFor, speedGuessFor } from "@/lib/osu/modmath";
import {
  classify, parsePaste, rowFromLink, secondsToDrain, type ParsedRow,
} from "@/lib/import/parse";
import {
  ROLE_ORDER_KEY, describeScores, entryName, findDailyEntries, getExistingEntryKeys, getPackVotes,
  getGains, getRecommendations, getRole, getRoles, getStayVotes, gradeText, onLadder, type BankRow,
  type GainPick, type Recommendations,
} from "@/lib/queries";
import { dayKey } from "@/lib/daily";
import { NO_STAY, NO_VOTES, voteFor, type StayTally, type VoteTally } from "@/lib/votes";
import type { ChangeDetail } from "@/lib/changes";
import { announceEntries } from "@/lib/discord";

async function record(
  actorId: number | undefined,
  actorName: string | undefined,
  action: string,
  entityType: string,
  entityId: number | null,
  detail?: unknown,
) {
  await db.insert(auditLog).values({
    actorId: actorId ?? null,
    actorName: actorName ?? null,
    action,
    entityType,
    entityId,
    detail: detail ? (detail as object) : null,
  });
}

/** Splits a textarea into trimmed, non-empty lines. */
function splitLines(text: string): string[] {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/* ---------------------------------------------------------------- preview */

export type PreviewRow = Omit<ParsedRow, "tierObj"> & {
  tierOrder: number | null;
  /** Nomod values from the osu! API, so a mod change recalculates from the base. */
  baseCs: number | null;
  baseAr: number | null;
  baseOd: number | null;
  baseBpm: number | null;
  baseDrainSeconds: number | null;
  baseStars: number | null;
};

/**
 * Parses a paste, enriches every difficulty ID against the osu! API in
 * batches of 50, then applies the row's mod. The API's nomod numbers win
 * over the sheet's, so a mod is never applied twice.
 */
export async function previewPaste(
  text: string,
  defaults?: { tier?: string; categories?: string[]; mod?: string },
  asLinks?: boolean,
): Promise<{ mode: string | null; rows: PreviewRow[] }> {
  await requirePermission("maps.add");

  const parsed = asLinks
    ? {
        mode: "links" as string | null,
        // One link per line, all sharing the pack, categories and mod chosen above.
        rows: splitLines(text).map((l) => rowFromLink(l, defaults)),
      }
    : parsePaste(text);

  const existing = await getExistingEntryKeys();
  classify(parsed.rows, existing);

  const ids = parsed.rows
    .map((r) => r.beatmapId)
    .filter((n): n is number => typeof n === "number");

  let facts = new Map<number, BeatmapFacts>();
  let lookupWorked = true;
  try {
    facts = await fetchBeatmaps(ids);
  } catch {
    // A lookup failure must not lose the paste. Rows keep the sheet's values,
    // and nothing is reported as missing on the strength of a failed call.
    lookupWorked = false;
  }

  const rows: PreviewRow[] = [];
  for (const r of parsed.rows) {
    const f = r.beatmapId ? facts.get(r.beatmapId) : undefined;
    const { tierObj, ...rest } = r;

    // osu! knew nothing about this ID. Saying "pick a pack" here would imply
    // the row is one dropdown away from importable, when it is a dead ID.
    if (r.beatmapId && lookupWorked && !f) {
      rows.push({
        ...rest,
        tierOrder: tierObj ? tierObj.order : null,
        status: "error",
        notes: ["No beatmap with ID " + r.beatmapId + " on osu!"],
        baseCs: null, baseAr: null, baseOd: null,
        baseBpm: null, baseDrainSeconds: null, baseStars: null,
      });
      continue;
    }

    const base = {
      cs: f?.cs ?? r.cs ?? null,
      ar: f?.ar ?? r.ar ?? null,
      od: f?.od ?? r.od ?? null,
      bpm: f?.bpm ?? r.bpm ?? null,
      drainSeconds: f?.drainSeconds ?? r.drainSeconds ?? null,
    };
    const adjusted = applyMod(base, r.mod);

    // Star rating cannot be derived locally, so a modded row asks osu! for it.
    let stars = f?.stars ?? r.stars ?? null;
    if (r.beatmapId && r.mod !== "NM") {
      try {
        stars = (await fetchStarRating(r.beatmapId, modAcronyms(r.mod))) ?? stars;
      } catch {
        // Keep the nomod rating rather than dropping the row.
      }
    }

    rows.push({
      ...rest,
      tierOrder: tierObj ? tierObj.order : null,
      title: f?.title || r.title,
      version: f?.version || r.version,
      mapper: f?.mapper || r.mapper,
      beatmapsetId: f?.osuBeatmapsetId ?? r.beatmapsetId,
      stars,
      bpm: adjusted.bpm,
      drainSeconds: adjusted.drainSeconds,
      drain: secondsToDrain(adjusted.drainSeconds),
      cs: adjusted.cs,
      ar: adjusted.ar,
      od: adjusted.od,
      // Pacing is derived when the sheet did not say, so links get it too.
      length: r.length || lengthBucketFor(adjusted.drainSeconds),
      speed: r.speed || speedGuessFor(adjusted.bpm),
      baseCs: base.cs,
      baseAr: base.ar,
      baseOd: base.od,
      baseBpm: base.bpm,
      baseDrainSeconds: base.drainSeconds,
      baseStars: f?.stars ?? null,
    });
  }

  return { mode: parsed.mode, rows };
}

/** Mod adjusted star rating for one map. Everything else recalculates in the browser. */
export async function starRatingFor(
  osuBeatmapId: number,
  mod: string,
): Promise<number | null> {
  await requirePermission("maps.add");
  const acronyms = modAcronyms(mod);
  if (!acronyms.length) return null;
  try {
    return await fetchStarRating(osuBeatmapId, acronyms);
  } catch {
    return null;
  }
}

/* ----------------------------------------------------------------- import */

const ImportRow = z.object({
  beatmapId: z.number().int().positive(),
  beatmapsetId: z.number().int().nullable().optional(),
  title: z.string().default(""),
  version: z.string().default(""),
  mapper: z.string().default(""),
  mod: z.string().default("NM"),
  tierOrder: z.number().int().min(1).max(16),
  categories: z.array(z.string().min(1)).min(1),
  length: z.string().default(""),
  speed: z.string().default(""),
  stars: z.number().nullable().optional(),
  bpm: z.number().nullable().optional(),
  drainSeconds: z.number().nullable().optional(),
  cs: z.number().nullable().optional(),
  ar: z.number().nullable().optional(),
  od: z.number().nullable().optional(),
  raw: z.record(z.string(), z.string()).optional(),
});

export async function importRows(
  rowsInput: unknown,
  source: "paste" | "upload" | "link" = "paste",
) {
  const staff = await requirePermission("maps.add");
  const rows = z.array(ImportRow).parse(rowsInput);
  if (!rows.length) return { created: 0, batchId: null as number | null };

  const [batch] = await db
    .insert(suggestionBatches)
    .values({ createdById: staff.id, source, rowCount: rows.length })
    .returning({ id: suggestionBatches.id });

  await db.insert(suggestions).values(
    rows.map((r) => ({
      batchId: batch.id,
      submittedById: staff.id,
      status: "pending",
      osuBeatmapId: r.beatmapId,
      osuBeatmapsetId: r.beatmapsetId ?? null,
      rawPayload: r.raw ?? null,
      title: r.title,
      version: r.version,
      mapper: r.mapper,
      mod: normalizeMod(r.mod),
      proposedTierOrder: r.tierOrder,
      proposedCategories: normalizeCategories(r.categories),
      proposedLength: normalizeLength(r.length) || null,
      proposedSpeed: normalizeSpeed(r.speed) || null,
      stars: r.stars ?? null,
      bpm: r.bpm ?? null,
      drainSeconds: r.drainSeconds ?? null,
      cs: r.cs ?? null,
      ar: r.ar ?? null,
      od: r.od ?? null,
    })),
  );

  await record(staff.id, staff.name ?? undefined, "suggestions.import", "batch", batch.id, {
    rows: rows.length,
    source,
  });

  revalidatePath("/staff");
  revalidatePath("/staff/queue");
  return { created: rows.length, batchId: batch.id };
}

/* ---------------------------------------------------------------- reviews */

/**
 * Makes sure every beatmap has a row, looking the new ones up on osu! 50 to
 * a request. Returns each osu! beatmap ID's row ID.
 */
async function ensureBeatmaps(osuBeatmapIds: number[]): Promise<Map<number, number>> {
  const ids = Array.from(new Set(osuBeatmapIds));
  const rowIds = async () => {
    const rows = await db
      .select({ id: beatmaps.id, osuBeatmapId: beatmaps.osuBeatmapId })
      .from(beatmaps)
      .where(inArray(beatmaps.osuBeatmapId, ids));
    return new Map(rows.map((r) => [r.osuBeatmapId, r.id]));
  };

  const found = await rowIds();
  const missing = ids.filter((id) => !found.has(id));
  if (!missing.length) return found;

  let facts = new Map<number, BeatmapFacts>();
  try {
    facts = await fetchBeatmaps(missing);
  } catch {
    // Every missing map goes in as Unknown.
  }

  await db
    .insert(beatmaps)
    .values(
      missing.map((osuBeatmapId) => {
        const f = facts.get(osuBeatmapId);
        return {
          osuBeatmapId,
          osuBeatmapsetId: f?.osuBeatmapsetId ?? null,
          artist: f?.artist ?? null,
          title: f?.title ?? "Unknown",
          version: f?.version ?? null,
          mapper: f?.mapper ?? null,
          mapperUserId: f?.mapperUserId ?? null,
          stars: f?.stars ?? null,
          bpm: f?.bpm ?? null,
          drainSeconds: f?.drainSeconds ?? null,
          totalSeconds: f?.totalSeconds ?? null,
          cs: f?.cs ?? null,
          ar: f?.ar ?? null,
          od: f?.od ?? null,
          hp: f?.hp ?? null,
          maxCombo: f?.maxCombo ?? null,
          noteCount: f?.noteCount ?? null,
          status: f?.status ?? null,
          coverUrl: f?.coverUrl ?? null,
          cardUrl: f?.cardUrl ?? null,
          listUrl: f?.listUrl ?? null,
          lastSyncedAt: f ? new Date() : null,
        };
      }),
    )
    .onConflictDoNothing();
  return rowIds();
}

/** The single place anything is written into entries. */
export async function approveSuggestions(ids: number[]) {
  const reviewer = await requirePermission("queue.approve");
  if (!ids.length) return { approved: 0 };

  // A pack is required before anything reaches the ladder.
  const rows = (
    await db.select().from(suggestions).where(inArray(suggestions.id, ids))
  ).filter(
    (s): s is Suggestion & { proposedTierOrder: number } =>
      s.status === "pending" && s.proposedTierOrder != null,
  );
  if (!rows.length) return { approved: 0 };

  const beatmapRowIds = await ensureBeatmaps(rows.map((s) => s.osuBeatmapId));

  const { added, approved } = await db.transaction(async (tx) => {
    const created = await tx
      .insert(entries)
      .values(
        rows.map((s) => ({
          beatmapId: beatmapRowIds.get(s.osuBeatmapId)!,
          mod: normalizeMod(s.mod),
          tierOrder: s.proposedTierOrder,
          // The importer will not send a row without one, so this only stands in
          // for a suggestion that somehow arrived with the field empty.
          categories: s.proposedCategories.length
            ? normalizeCategories(s.proposedCategories)
            : [CATEGORIES[0]],
          lengthBucket: s.proposedLength,
          speedBucket: s.proposedSpeed,
          stars: s.stars,
          bpm: s.bpm,
          drainSeconds: s.drainSeconds,
          cs: s.cs,
          ar: s.ar,
          od: s.od,
          judgedById: reviewer.id,
          judgedByName: reviewer.name ?? null,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: entries.id });

    const marked = await tx
      .update(suggestions)
      .set({ status: "approved", reviewerId: reviewer.id, reviewedAt: new Date() })
      .where(
        and(
          inArray(suggestions.id, rows.map((s) => s.id)),
          eq(suggestions.status, "pending"),
        ),
      )
      .returning({ id: suggestions.id });

    return { added: created.map((e) => e.id), approved: marked.length };
  });

  await record(reviewer.id, reviewer.name ?? undefined, "suggestions.approve", "suggestion", null, {
    ids,
    approved,
  });
  await announceEntries(added);
  revalidatePath("/staff");
  revalidatePath("/staff/queue");
  revalidatePath("/maps");
  revalidatePath("/ladder");
  revalidatePath("/");
  return { approved };
}

export async function rejectSuggestions(ids: number[], note?: string) {
  const staff = await requirePermission("queue.review");
  if (!ids.length) return { rejected: 0 };
  await db
    .update(suggestions)
    .set({
      status: "rejected",
      reviewerId: staff.id,
      reviewNote: note ?? null,
      reviewedAt: new Date(),
    })
    .where(and(inArray(suggestions.id, ids), eq(suggestions.status, "pending")));
  await record(staff.id, staff.name ?? undefined, "suggestions.reject", "suggestion", null, {
    ids,
  });
  revalidatePath("/staff");
  revalidatePath("/staff/queue");
  return { rejected: ids.length };
}

export async function setSuggestionTier(id: number, tierName: string) {
  await requirePermission("queue.review");
  const t = tierByName(tierName);
  await db
    .update(suggestions)
    .set({ proposedTierOrder: t ? t.order : null })
    .where(eq(suggestions.id, id));
  revalidatePath("/staff/queue");
}


/* ------------------------------------------------------------- bank admin */

/**
 * Edits everything staff assign on a banked entry. Changing the mod
 * recalculates the figures from the beatmap's nomod values, re-fetches the
 * star rating and takes off the scores set under the old mod; beatmap and
 * mod are unique, so a collision is checked before anything is written.
 * `pack` moves the entry into a special pack by its ID, or onto the ladder
 * with null.
 */
export async function updateEntry(
  entryId: number,
  patch: {
    tier?: string;
    pack?: number | null;
    categories?: string[];
    mod?: string;
    length?: string;
    speed?: string;
  },
) {
  const staff = await requirePermission("bank.edit");

  const [current] = await db
    .select({
      id: entries.id,
      beatmapId: entries.beatmapId,
      mod: entries.mod,
      tierOrder: entries.tierOrder,
      categories: entries.categories,
      packId: entries.packId,
      packName: packs.name,
      osuBeatmapId: beatmaps.osuBeatmapId,
      baseCs: beatmaps.cs,
      baseAr: beatmaps.ar,
      baseOd: beatmaps.od,
      baseBpm: beatmaps.bpm,
      baseDrain: beatmaps.drainSeconds,
    })
    .from(entries)
    .innerJoin(beatmaps, eq(entries.beatmapId, beatmaps.id))
    .leftJoin(packs, eq(entries.packId, packs.id))
    .where(eq(entries.id, entryId));
  if (!current) throw new Error("That entry no longer exists");

  const set: Record<string, unknown> = { updatedAt: new Date() };
  // What players whose levels move are told happened to the map.
  const detail: ChangeDetail = {};

  if (patch.tier) {
    const t = tierByName(patch.tier);
    if (!t) throw new Error("Unknown pack: " + patch.tier);
    set.tierOrder = t.order;
    if (t.order !== current.tierOrder) detail.tier = [current.tierOrder, t.order];
  }
  const movesPack = patch.pack !== undefined && patch.pack !== current.packId;
  let packName: string | null = null;
  if (movesPack && patch.pack != null) {
    if (!Number.isSafeInteger(patch.pack)) throw new Error("That isn't a special pack");
    const [pack] = await db
      .select({ id: packs.id, name: packs.name })
      .from(packs)
      .where(eq(packs.id, patch.pack));
    if (!pack) throw new Error("That special pack no longer exists");
    packName = pack.name;
  }
  if (movesPack) {
    set.packId = patch.pack;
    detail.pack = [current.packName, packName];
  }
  if (patch.categories) {
    const categories = normalizeCategories(patch.categories);
    if (!categories.length) throw new Error("Pick at least one category");
    set.categories = categories;
    const was = normalizeCategories(current.categories);
    if (was.join("|") !== categories.join("|")) detail.categories = [was, categories];
  }
  if (patch.length !== undefined) set.lengthBucket = normalizeLength(patch.length) || null;
  if (patch.speed !== undefined) set.speedBucket = normalizeSpeed(patch.speed) || null;

  const nextMod = patch.mod ? normalizeMod(patch.mod) : null;
  if (nextMod && nextMod !== current.mod) {
    const clash = await db.query.entries.findFirst({
      where: and(eq(entries.beatmapId, current.beatmapId), eq(entries.mod, nextMod)),
    });
    if (clash) throw new Error("This map is already in the bank under " + nextMod);
    detail.mod = [current.mod, nextMod];

    const adjusted = applyMod(
      {
        cs: current.baseCs,
        ar: current.baseAr,
        od: current.baseOd,
        bpm: current.baseBpm,
        drainSeconds: current.baseDrain,
      },
      nextMod,
    );
    set.mod = nextMod;
    set.cs = adjusted.cs;
    set.ar = adjusted.ar;
    set.od = adjusted.od;
    set.bpm = adjusted.bpm;
    set.drainSeconds = adjusted.drainSeconds;

    // Star rating needs osu!'s calculator, so it is asked for rather than derived.
    try {
      const sr = await fetchStarRating(current.osuBeatmapId, modAcronyms(nextMod));
      if (sr != null) set.stars = sr;
    } catch {
      // Keep the previous rating rather than blanking it.
    }

    // Pacing follows the new length unless staff set it in the same edit.
    if (patch.length === undefined) {
      set.lengthBucket = lengthBucketFor(adjusted.drainSeconds) || null;
    }
  }

  await db.update(entries).set(set).where(eq(entries.id, entryId));
  // The scores set under the old mod come off with it.
  const cleared = set.mod ? await clearOffModScores(entryId) : [];
  await record(
    staff.id, staff.name ?? undefined, "entry.update", "entry", entryId,
    cleared.length ? { ...patch, cleared } : patch,
  );
  // A new pack or category changes what every play on the map is worth.
  const cause = { kind: "entry" as const, entryId, detail };
  if (patch.tier || patch.categories || movesPack) await refreshEntryPlayers(entryId, cause);
  for (const userId of new Set(cleared.map((s) => s.userId))) await refreshProgress(userId, cause);

  revalidatePath("/staff/bank");
  revalidatePath("/maps");
  revalidatePath("/ladder");
  revalidatePath("/packs/[id]", "page");
  if (movesPack) revalidatePath("/staff/packs", "layout");
  revalidatePath("/");
}

export async function removeEntry(entryId: number) {
  const staff = await requirePermission("bank.edit");
  await db
    .update(entries)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(entries.id, entryId));
  await record(staff.id, staff.name ?? undefined, "entry.remove", "entry", entryId);
  await refreshEntryPlayers(entryId, { kind: "entry", entryId, detail: { removed: true } });
  revalidatePath("/staff/bank");
  revalidatePath("/maps");
  revalidatePath("/ladder");
  revalidatePath("/packs/[id]", "page");
}

/** Puts a removed entry back on the ladder. Removing only clears the flag. */
export async function restoreEntry(entryId: number) {
  const staff = await requirePermission("bank.edit");
  await db
    .update(entries)
    .set({ isActive: true, updatedAt: new Date() })
    .where(eq(entries.id, entryId));
  await record(staff.id, staff.name ?? undefined, "entry.restore", "entry", entryId);
  await refreshEntryPlayers(entryId, { kind: "entry", entryId, detail: { restored: true } });
  revalidatePath("/staff/bank");
  revalidatePath("/maps");
  revalidatePath("/ladder");
  revalidatePath("/packs/[id]", "page");
}

/** Throws unless a key names a staff role. */
async function assertRole(role: string) {
  if (role === PLAYER.key || (await getRole(role)).key !== role) {
    throw new Error("That role doesn't exist");
  }
}

/** Stops the last admin locking themselves out of the staff area. */
async function assertAdminStays(adminId: number, userId: number) {
  if (userId !== adminId) return;
  const [{ n }] = await db
    .select({ n: rawSql<number>`count(*)::int` })
    .from(users)
    .where(rawSql`'admin' = any(${users.roles})`);
  if (n <= 1) throw new Error("You are the only admin, make someone else one first");
}

/** A user's roles with this one added, once. */
const withRole = (role: string) =>
  rawSql`array_append(array_remove(${users.roles}, ${role}::text), ${role}::text)`;

/** Gives someone a role on top of any they already hold. */
export async function grantRole(userId: number, role: string) {
  const admin = await requireAdmin();
  await assertRole(role);
  await db
    .update(users)
    .set({ roles: withRole(role), updatedAt: new Date() })
    .where(eq(users.id, userId));
  await record(admin.id, admin.name ?? undefined, "user.role.grant", "user", userId, { role });
  revalidatePath("/staff/members");
}

/** Takes one role off someone, leaving any others. */
export async function revokeRole(userId: number, role: string) {
  const admin = await requireAdmin();
  if (role === "admin") await assertAdminStays(admin.id, userId);
  await db
    .update(users)
    .set({ roles: rawSql`array_remove(${users.roles}, ${role}::text)`, updatedAt: new Date() })
    .where(eq(users.id, userId));
  await record(admin.id, admin.name ?? undefined, "user.role.revoke", "user", userId, { role });
  revalidatePath("/staff/members");
}

/** Takes every role off someone, which makes them an ordinary player again. */
export async function removeFromStaff(userId: number) {
  const admin = await requireAdmin();
  await assertAdminStays(admin.id, userId);
  await db.update(users).set({ roles: [], updatedAt: new Date() }).where(eq(users.id, userId));
  await record(admin.id, admin.name ?? undefined, "user.role.clear", "user", userId);
  revalidatePath("/staff/members");
}

/** Gives a role by osu! ID or username, creating the local row if needed. */
export async function addStaffMember(
  identifier: string,
  role: string,
): Promise<{ username: string; created: boolean }> {
  const admin = await requireAdmin();
  await assertRole(role);
  const trimmed = identifier.trim();
  if (!trimmed) throw new Error("Enter an osu! user ID or username");

  const profile = await fetchUser(trimmed);
  if (!profile) throw new Error("No osu! player found for " + trimmed);

  const existing = await db.query.users.findFirst({
    where: eq(users.osuUserId, profile.id),
  });

  if (existing) {
    await db
      .update(users)
      .set({ roles: withRole(role), username: profile.username, updatedAt: new Date() })
      .where(eq(users.id, existing.id));
    await record(admin.id, admin.name ?? undefined, "user.role.grant", "user", existing.id, { role });
    revalidatePath("/staff/members");
    return { username: profile.username, created: false };
  }

  const [created] = await db
    .insert(users)
    .values({
      osuUserId: profile.id,
      username: profile.username,
      avatarUrl: profile.avatar_url,
      countryCode: profile.country_code,
      globalRank: profile.statistics?.global_rank ?? null,
      roles: [role],
    })
    .returning({ id: users.id });

  await record(admin.id, admin.name ?? undefined, "user.add", "user", created.id, {
    role,
    osuUserId: profile.id,
  });
  revalidatePath("/staff/members");
  return { username: profile.username, created: true };
}

/* ------------------------------------------------------------------ roles */

/** A permission list from the form: known ones only, each once, in board order. */
function permissionList(given: string[]): Permission[] {
  return PERMISSIONS.map((p) => p.key).filter((key) => given.includes(key));
}

/** The names of the custom roles, less the one being renamed. */
async function customNames(except?: number): Promise<string[]> {
  const skip = except == null ? null : customRoleKey(except);
  return (await getRoles()).filter((r) => !r.builtIn && r.key !== skip).map((r) => r.name);
}

/** Makes a role granting the chosen permissions. */
export async function createRole(name: string, permissions: string[]): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  const clean = String(name ?? "").trim();
  const problem = roleNameProblem(clean, await customNames());
  if (problem) return { error: problem };

  const granted = permissionList(permissions);
  const [row] = await db
    .insert(roles)
    .values({ name: clean, permissions: granted })
    .returning({ id: roles.id });
  await record(admin.id, admin.name ?? undefined, "role.create", "role", row.id, {
    name: clean,
    permissions: granted,
  });
  revalidatePath("/staff/roles");
  return {};
}

/** Renames a custom role, or changes what it grants. */
export async function updateRole(
  id: number,
  patch: { name?: string; permissions?: string[] },
): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  const set: { name?: string; permissions?: Permission[] } = {};
  if (patch.name !== undefined) {
    const clean = String(patch.name).trim();
    const problem = roleNameProblem(clean, await customNames(id));
    if (problem) return { error: problem };
    set.name = clean;
  }
  if (patch.permissions) set.permissions = permissionList(patch.permissions);
  if (!set.name && !set.permissions) return {};

  const [row] = await db.update(roles).set(set).where(eq(roles.id, id)).returning({ id: roles.id });
  if (!row) return { error: "That role no longer exists." };
  await record(admin.id, admin.name ?? undefined, "role.update", "role", id, set);
  revalidatePath("/staff/roles");
  return {};
}

/** Deletes a custom role, taking it off everyone who held it. */
export async function deleteRole(id: number) {
  const admin = await requireAdmin();
  const key = customRoleKey(id);
  const holders = await db.transaction(async (tx) => {
    const held = await tx
      .update(users)
      .set({ roles: rawSql`array_remove(${users.roles}, ${key}::text)`, updatedAt: new Date() })
      .where(rawSql`${key}::text = any(${users.roles})`)
      .returning({ id: users.id });
    await tx.delete(roles).where(eq(roles.id, id));
    return held.length;
  });
  await record(admin.id, admin.name ?? undefined, "role.delete", "role", id, { holders });
  revalidatePath("/staff/roles");
}

/**
 * Moves a role one place up or down the ranking. Admin stays on top, and
 * the team page shows everyone under the highest role they hold.
 */
export async function moveRole(key: string, direction: -1 | 1) {
  const admin = await requireAdmin();
  if (direction !== -1 && direction !== 1) return;
  const keys = (await getRoles()).map((r) => r.key).filter((k) => k !== "admin");
  const from = keys.indexOf(key);
  const to = from + direction;
  if (from === -1 || to < 0 || to >= keys.length) return;
  [keys[from], keys[to]] = [keys[to], keys[from]];

  const value = keys.join(",");
  await db
    .insert(siteConfig)
    .values({ key: ROLE_ORDER_KEY, value })
    .onConflictDoUpdate({ target: siteConfig.key, set: { value, updatedAt: new Date() } });
  await record(admin.id, admin.name ?? undefined, "role.move", "role", customRoleId(key), {
    key,
    direction,
  });
  revalidatePath("/staff/roles");
}

/* ---------------------------------------------------------- special packs */

/** The special packs' names, less the one being renamed. */
async function packNames(except?: number): Promise<string[]> {
  const rows = await db.select({ id: packs.id, name: packs.name }).from(packs);
  return rows.filter((r) => r.id !== except).map((r) => r.name);
}

function revalidatePacks() {
  revalidatePath("/staff/packs", "layout");
  revalidatePath("/ladder");
  revalidatePath("/packs/[id]", "page");
}

/** Makes a special pack, which staff can then add maps to. */
export async function createPack(input: {
  name: string;
  color: string;
  description?: string;
}): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  const name = String(input.name ?? "").trim();
  const problem = packNameProblem(name, await packNames());
  if (problem) return { error: problem };
  const color = packColor(input.color);
  if (!color) return { error: "Pick a colour." };
  const description = packDescription(input.description);

  const [row] = await db
    .insert(packs)
    .values({ name, color, description })
    .returning({ id: packs.id });
  await record(admin.id, admin.name ?? undefined, "pack.create", "pack", row.id, { name, color });
  revalidatePacks();
  return {};
}

/** Renames a special pack, or changes its colour or description. */
export async function updatePack(
  id: number,
  patch: { name?: string; color?: string; description?: string },
): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  const set: { name?: string; color?: string; description?: string | null } = {};
  if (patch.name !== undefined) {
    const name = String(patch.name).trim();
    const problem = packNameProblem(name, await packNames(id));
    if (problem) return { error: problem };
    set.name = name;
  }
  if (patch.color !== undefined) {
    const color = packColor(patch.color);
    if (!color) return { error: "Pick a colour." };
    set.color = color;
  }
  if (patch.description !== undefined) set.description = packDescription(patch.description);
  if (!Object.keys(set).length) return {};

  const [row] = await db.update(packs).set(set).where(eq(packs.id, id)).returning({ id: packs.id });
  if (!row) return { error: "That pack no longer exists." };
  await record(admin.id, admin.name ?? undefined, "pack.update", "pack", id, set);
  revalidatePacks();
  return {};
}

/**
 * Adds maps straight into a special pack, past the queue, from rows the
 * importer previewed. A map already in the bank under that mod is skipped.
 */
export async function addPackMaps(packId: number, rowsInput: unknown) {
  const admin = await requireAdmin();
  const rows = z.array(ImportRow).parse(rowsInput);
  const [pack] = await db.select({ id: packs.id }).from(packs).where(eq(packs.id, packId));
  if (!pack) throw new Error("That special pack no longer exists");
  if (!rows.length) return { added: 0 };

  const beatmapRowIds = await ensureBeatmaps(rows.map((r) => r.beatmapId));
  const created = await db
    .insert(entries)
    .values(
      rows.map((r) => ({
        beatmapId: beatmapRowIds.get(r.beatmapId)!,
        mod: normalizeMod(r.mod),
        tierOrder: r.tierOrder,
        packId,
        categories: normalizeCategories(r.categories),
        lengthBucket: normalizeLength(r.length) || null,
        speedBucket: normalizeSpeed(r.speed) || null,
        stars: r.stars ?? null,
        bpm: r.bpm ?? null,
        drainSeconds: r.drainSeconds ?? null,
        cs: r.cs ?? null,
        ar: r.ar ?? null,
        od: r.od ?? null,
        judgedById: admin.id,
        judgedByName: admin.name ?? null,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: entries.id });

  await record(admin.id, admin.name ?? undefined, "pack.maps.add", "pack", packId, {
    rows: rows.length,
    added: created.length,
  });
  await announceEntries(created.map((e) => e.id));
  revalidatePacks();
  revalidatePath("/staff/bank");
  return { added: created.length };
}

/** Deletes a special pack with its maps and every score on them. */
export async function deletePack(id: number) {
  const admin = await requireAdmin();
  const [{ n }] = await db
    .select({ n: rawSql<number>`count(*)::int` })
    .from(entries)
    .where(eq(entries.packId, id));
  const [row] = await db.delete(packs).where(eq(packs.id, id)).returning({ name: packs.name });
  if (!row) return;
  await record(admin.id, admin.name ?? undefined, "pack.delete", "pack", id, {
    name: row.name,
    maps: n,
  });
  revalidatePacks();
  revalidatePath("/staff/bank");
}

/* ----------------------------------------------------------------- scores */

/**
 * Deletes a score from its map, the player's profile and their levels. Its
 * osu! score ID is kept, so neither the sync nor a link brings it back.
 */
export async function deleteScore(scoreId: number) {
  const staff = await requirePermission("scores.delete");
  const gone = await db.transaction(async (tx) => {
    const [row] = await tx.delete(scores).where(eq(scores.id, scoreId)).returning();
    if (row?.osuScoreId != null) {
      await tx
        .insert(deletedScores)
        .values({ osuScoreId: row.osuScoreId, deletedById: staff.id })
        .onConflictDoNothing();
      await tx.delete(playHistory).where(eq(playHistory.osuScoreId, row.osuScoreId));
    }
    return row;
  });
  if (!gone) throw new Error("That score is already gone");

  await record(staff.id, staff.name ?? undefined, "score.delete", "score", scoreId, {
    userId: gone.userId,
    entryId: gone.entryId,
    osuScoreId: gone.osuScoreId,
    grade: gone.grade,
    missCount: gone.missCount,
    accuracy: gone.accuracy,
  });
  await refreshProgress(gone.userId, { kind: "score", entryId: gone.entryId });
}

/* ------------------------------------------------------------- pack votes */

/**
 * Sets the signed in player's vote on an entry's pack to a pack, or takes
 * it back with null, and returns the entry's counts as they now stand.
 */
export async function votePack(
  entryId: number,
  tierOrder: number | null,
): Promise<{ tally: VoteTally; error?: string }> {
  const session = await auth();
  if (!session?.userId) return { tally: NO_VOTES, error: "Sign in to vote" };
  if (!Number.isSafeInteger(entryId) || (tierOrder !== null && !Number.isSafeInteger(tierOrder))) {
    return { tally: NO_VOTES, error: "That isn't a vote" };
  }

  const [[entry], [me]] = await Promise.all([
    db
      .select({ tierOrder: entries.tierOrder })
      .from(entries)
      .where(and(eq(entries.id, entryId), eq(entries.isActive, true))),
    db.select({ bannedAt: users.bannedAt }).from(users).where(eq(users.id, session.userId)),
  ]);
  const counts = async () =>
    (await getPackVotes([entryId], session.userId)).get(entryId) ?? NO_VOTES;
  if (!entry) return { tally: NO_VOTES, error: "That map isn't in the bank" };
  if (!me || me.bannedAt) return { tally: await counts(), error: "You can't vote" };

  if (tierOrder === null) {
    await db
      .delete(entryVotes)
      .where(and(eq(entryVotes.entryId, entryId), eq(entryVotes.userId, session.userId)));
  } else {
    if (voteFor(entry.tierOrder, tierOrder) === null || !tierByOrder(tierOrder)) {
      return { tally: await counts(), error: "This map moved packs, reload to vote" };
    }
    await db
      .insert(entryVotes)
      .values({ entryId, userId: session.userId, tierOrder })
      .onConflictDoUpdate({
        target: [entryVotes.entryId, entryVotes.userId],
        set: { tierOrder, updatedAt: new Date() },
      });
  }
  return { tally: await counts() };
}

/* ------------------------------------------------------------- stay votes */

const SPOTLIGHT_NOTE_MAX = 140;

/** Whether an entry is listed in the bank. */
async function isListed(entryId: number): Promise<boolean> {
  if (!Number.isSafeInteger(entryId)) return false;
  const [row] = await db
    .select({ id: entries.id })
    .from(entries)
    .where(and(eq(entries.id, entryId), eq(entries.isActive, true)));
  return !!row;
}

/**
 * The signed in staff member's call on whether an entry stays in its pack:
 * true to stay, false to go, null to take the vote back.
 */
export async function voteStay(
  entryId: number,
  stay: boolean | null,
): Promise<{ tally: StayTally; error?: string }> {
  const staff = await requirePermission("maps.vote");
  if (stay !== null && typeof stay !== "boolean") return { tally: NO_STAY, error: "That isn't a vote" };
  if (!(await isListed(entryId))) return { tally: NO_STAY, error: "That map isn't in the bank" };

  if (stay === null) {
    await db
      .delete(stayVotes)
      .where(and(eq(stayVotes.entryId, entryId), eq(stayVotes.userId, staff.id)));
  } else {
    await db
      .insert(stayVotes)
      .values({ entryId, userId: staff.id, stay })
      .onConflictDoUpdate({
        target: [stayVotes.entryId, stayVotes.userId],
        set: { stay, updatedAt: new Date() },
      });
  }
  return { tally: (await getStayVotes([entryId], staff.id)).get(entryId) ?? NO_STAY };
}

/** Pins an entry to the top of the votes page, with a line on why. */
export async function spotlightEntry(entryId: number, note: string): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  const text = String(note ?? "").replace(/\s+/g, " ").trim();
  if (text.length > SPOTLIGHT_NOTE_MAX) {
    return { error: "Keep it to " + SPOTLIGHT_NOTE_MAX + " characters." };
  }
  if (!(await isListed(entryId))) return { error: "That map isn't in the bank" };

  await db
    .insert(spotlights)
    .values({ entryId, note: text || null, byId: admin.id })
    .onConflictDoUpdate({ target: spotlights.entryId, set: { note: text || null, byId: admin.id } });
  await record(
    admin.id, admin.name ?? undefined, "entry.spotlight", "entry", entryId,
    text ? { note: text } : undefined,
  );
  revalidatePath("/staff", "layout");
  return {};
}

export async function unspotlightEntry(entryId: number) {
  const admin = await requireAdmin();
  await db.delete(spotlights).where(eq(spotlights.entryId, entryId));
  await record(admin.id, admin.name ?? undefined, "entry.unspotlight", "entry", entryId);
  revalidatePath("/staff", "layout");
}

/** Listed ladder entries matching a beatmap ID, link or name, for the daily calendar. */
export async function searchDailyEntries(q: string): Promise<BankRow[]> {
  await requireAdmin();
  return findDailyEntries(String(q ?? "").slice(0, 200));
}

/** A day from today on, as "YYYY-MM-DD", or null. */
function editableDay(day: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return null;
  return day >= dayKey() ? day : null;
}

/** Sets the map of the day for today or a later day. */
export async function setDailyMap(day: string, entryId: number): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  const d = editableDay(String(day));
  if (!d) return { error: "Past days can't be changed." };
  if (!Number.isSafeInteger(entryId)) return { error: "That map isn't in the bank" };
  const [row] = await db
    .select({ id: entries.id })
    .from(entries)
    .where(and(eq(entries.id, entryId), eq(entries.isActive, true), onLadder));
  if (!row) return { error: "Only maps on the ladder can be the map of the day." };

  await db
    .insert(dailyMaps)
    .values({ day: d, entryId, byId: admin.id })
    .onConflictDoUpdate({ target: dailyMaps.day, set: { entryId, byId: admin.id, createdAt: new Date() } });
  await record(admin.id, admin.name ?? undefined, "daily.set", "entry", entryId, { day: d });
  revalidatePath("/staff/daily");
  revalidatePath("/");
  return {};
}

/** Hands a day back to the daily pick. */
export async function clearDailyMap(day: string): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  const d = editableDay(String(day));
  if (!d) return { error: "Past days can't be changed." };
  await db.delete(dailyMaps).where(eq(dailyMaps.day, d));
  await record(admin.id, admin.name ?? undefined, "daily.clear", "day", null, { day: d });
  revalidatePath("/staff/daily");
  revalidatePath("/");
  return {};
}

/**
 * Closes the vote on an entry: "stay" leaves it where it is, "remove" moves
 * it to its pack's Deleted special pack. Either way its votes and pin are
 * cleared, and the log keeps who voted which way.
 */
export async function settleStay(entryId: number, outcome: "stay" | "remove") {
  const staff = await requirePermission("bank.edit");
  if (outcome !== "stay" && outcome !== "remove") throw new Error("That isn't an outcome");
  if (!(await isListed(entryId))) throw new Error("That map isn't in the bank");

  const tally = (await getStayVotes([entryId], null)).get(entryId) ?? NO_STAY;
  const detail = { stay: tally.stay, delete: tally.drop };
  if (outcome === "remove") await moveToDeleted(staff, entryId, detail);
  else await record(staff.id, staff.name ?? undefined, "entry.keep", "entry", entryId, detail);
  await db.delete(stayVotes).where(eq(stayVotes.entryId, entryId));
  await db.delete(spotlights).where(eq(spotlights.entryId, entryId));
  revalidatePath("/staff", "layout");
}

/**
 * Moves an entry to the special pack named for its ladder pack, "Deleted
 * Ruby" for a Ruby map, made in the pack's colour when there is none.
 */
async function moveToDeleted(
  staff: { id: number; name: string | null },
  entryId: number,
  detail: object,
) {
  const [entry] = await db
    .select({ tierOrder: entries.tierOrder, packId: entries.packId, packName: packs.name })
    .from(entries)
    .leftJoin(packs, eq(entries.packId, packs.id))
    .where(eq(entries.id, entryId));
  const tier = tierByOrder(entry?.tierOrder);
  if (!entry || !tier) throw new Error("That map isn't in a pack");

  const name = deletedPackName(tier);
  const packId = await packCalled(staff, name, packColor(tier.color) ?? "#777777");
  await db
    .update(entries)
    .set({ packId, updatedAt: new Date() })
    .where(eq(entries.id, entryId));
  await record(staff.id, staff.name ?? undefined, "entry.drop", "entry", entryId, {
    ...detail,
    pack: name,
  });
  // A map off the ladder stops counting toward levels.
  if (entry.packId !== packId) {
    await refreshEntryPlayers(entryId, {
      kind: "entry",
      entryId,
      detail: { pack: [entry.packName, name] },
    });
  }
  revalidatePath("/staff/bank");
  revalidatePath("/maps");
  revalidatePath("/");
  revalidatePacks();
}

/** The special pack with this name in any case, made in `color` when missing. */
async function packCalled(
  staff: { id: number; name: string | null },
  name: string,
  color: string,
): Promise<number> {
  const called = rawSql`lower(${packs.name}) = ${name.toLowerCase()}`;
  const [found] = await db.select({ id: packs.id }).from(packs).where(called);
  if (found) return found.id;

  const [made] = await db
    .insert(packs)
    .values({ name, color })
    .onConflictDoNothing()
    .returning({ id: packs.id });
  // Another request made it first.
  if (!made) return (await db.select({ id: packs.id }).from(packs).where(called))[0].id;
  await record(staff.id, staff.name ?? undefined, "pack.create", "pack", made.id, { name, color });
  return made.id;
}

/* ------------------------------------------------------------------- team */

/**
 * Saves the signed in staff member's own links for the team page. Blank
 * boxes are dropped; anything that isn't a web address is refused.
 */
export async function setMyLinks(given: string[]): Promise<{ error?: string }> {
  const staff = await requireTeamMember();
  const filled = given.map((l) => String(l ?? "").trim()).filter(Boolean);
  if (filled.length > MAX_LINKS) return { error: "Two links at most." };

  const links: string[] = [];
  for (const text of filled) {
    const link = normalizeLink(text);
    if (!link) return { error: text.slice(0, 60) + " isn't a web address." };
    if (!links.includes(link)) links.push(link);
  }
  await db
    .update(users)
    .set({ socialLinks: links, updatedAt: new Date() })
    .where(eq(users.id, staff.id));
  revalidatePath("/team");
  return {};
}

/* ------------------------------------------------------------------- bell */

/** Marks the signed in player's level changes read, up to now. */
export async function markChangesSeen() {
  const session = await auth();
  if (!session?.userId) return;
  await db.update(users).set({ changesSeenAt: new Date() }).where(eq(users.id, session.userId));
}

/* ------------------------------------------------------------------- sync */

export type SyncSummary = {
  error?: string;
  /** Set when the cooldown refused the sync: seconds since the last one. */
  syncedSecondsAgo?: number;
  playsSeen: number;
  /** "Title [Diff] +DT · A", one for each score the sync kept. */
  imported: string[];
};

export async function syncMyScores(): Promise<SyncSummary> {
  const session = await auth();
  if (!session?.user) throw new Error("Sign in first");

  const [me] = await db
    .select({ lastSyncedAt: users.lastSyncedAt })
    .from(users)
    .where(eq(users.id, session.userId));
  const last = me?.lastSyncedAt ?? null;
  if (last && cooldownLeft(last) > 0) {
    return {
      syncedSecondsAgo: Math.round((Date.now() - last.getTime()) / 1000),
      playsSeen: 0,
      imported: [],
    };
  }

  // The app token, not the player's: theirs is only issued at sign in and
  // expires a day later, while recent plays are public either way.
  const result = await syncUser(session.userId, session.osuUserId);
  revalidatePath("/me");
  if (result.error) return { error: result.error, playsSeen: result.playsSeen, imported: [] };

  const lines = await describeScores(result.imported);
  return {
    playsSeen: result.playsSeen,
    imported: lines.map((s) => entryName(s) + " · " + s.grade),
  };
}

/* ------------------------------------------------------------ backfill */

export type BackfillSummary = {
  error?: string;
  /** "Title [Diff] +DT · A (2 misses)" for the score that was kept. */
  added?: string;
  /** True when it replaced a worse score of theirs on the same map. */
  improved?: boolean;
};

/** Adds one of the signed in player's own scores from its osu! link. */
export async function addScoreByLink(link: string): Promise<BackfillSummary> {
  const session = await auth();
  if (!session?.userId) return { error: "Sign in first." };

  const ref = parseScoreLink(String(link ?? "").slice(0, 300));
  if (!ref) {
    return { error: "That isn't a score link. It looks like https://osu.ppy.sh/scores/7534121696." };
  }
  if (ref.ruleset && ref.ruleset !== "osu") return { error: "Only osu!standard scores count." };

  const result = await backfillScore(session.userId, session.osuUserId, ref);
  if (!result.ok) return { error: result.error };
  revalidatePath("/me");

  const [line] = await describeScores([result.imported]);
  return {
    added: line ? entryName(line) + " · " + gradeText(line) : "the score",
    improved: result.improved,
  };
}

/** Another set of the maps that would raise the signed in player's level. */
export async function shuffleGains(turn: number): Promise<GainPick[] | null> {
  const session = await auth();
  if (!session?.userId) return null;
  return getGains(session.userId, Number.isSafeInteger(turn) && turn >= 0 ? turn : 0);
}

/** Another set of map picks for the signed in player. */
export async function shuffleRecommendations(seed: number): Promise<Recommendations | null> {
  const session = await auth();
  if (!session?.userId) return null;
  return getRecommendations(session.userId, Number.isSafeInteger(seed) ? seed : 0);
}
