import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { users } from "@/lib/schema";
import { getBank, getProfilePlays, getTierCounts, type ProfilePlay } from "@/lib/queries";
import { profileLists, type ShownPlay } from "@/lib/progress";
import { gradeRank } from "@/lib/grading";
import { TIERS, shortCategory, tierBySlug, tierFill } from "@/lib/tiers";
import { RankIcon } from "@/components/RankIcon";
import { BankCard } from "@/components/MapList";
import { GradeLetter, NONE, packHref } from "@/components/ui";
import { LiveRefresh } from "@/components/LiveRefresh";
import { MapTile } from "@/components/MapTile";
import { ViewSwitch } from "@/components/ViewSwitch";
import { PACK_VIEW_COOKIE, packView } from "@/lib/view";

export const dynamic = "force-dynamic";

const fmt = (n: number) => Math.round(n).toLocaleString("en");

type Params = Promise<{ osuUserId: string; pack: string }>;

/** A player who is not banned, by osu! user ID, or null. */
async function findPlayer(osuUserId: string) {
  const id = Number(osuUserId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [player] = await db
    .select({ id: users.id, osuUserId: users.osuUserId, username: users.username })
    .from(users)
    .where(and(eq(users.osuUserId, id), isNull(users.bannedAt)));
  return player ?? null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { osuUserId, pack } = await params;
  const tier = tierBySlug(pack);
  const player = tier ? await findPlayer(osuUserId) : null;
  return tier && player ? { title: player.username + " · " + tier.name } : {};
}

/**
 * One pack for one player: every map in it in the bank's order, with the
 * player's score on each. Maps they have not cleared are grayed out.
 */
export default async function PackPage({ params }: { params: Params }) {
  const { osuUserId, pack } = await params;
  const tier = tierBySlug(pack);
  const player = tier ? await findPlayer(osuUserId) : null;
  if (!tier || !player) notFound();

  const [session, maps, plays, counts, jar] = await Promise.all([
    auth(),
    getBank({ packs: { only: [tier.order] } }),
    getProfilePlays(player.id),
    getTierCounts(),
    cookies(),
  ]);
  const view = packView(jar.get(PACK_VIEW_COOKIE)?.value);

  // Places count across every play, not only this pack's.
  const byEntry = new Map(profileLists(plays, null).recent.map((p) => [p.entryId, p]));
  const cleared = maps.flatMap((m) => byEntry.get(m.entryId) ?? []);
  const best = cleared.reduce<string | null>(
    (b, p) => (b == null || gradeRank(p.grade) < gradeRank(b) ? p.grade : b),
    null,
  );
  const back = session?.userId === player.id ? "/me" : "/u/" + player.osuUserId;

  return (
    <div className="view">
      <LiveRefresh />

      <div className="stack">
        <div className="pk-nav">
          <Link className="lbl bm-back" href={back}>
            ← {player.username}
          </Link>
          <nav className="pk-strip" aria-label="Packs">
            {TIERS.map((t) =>
              counts.get(t.order) ? (
                <Link
                  key={t.slug}
                  href={packHref(player.osuUserId, t.slug)}
                  title={t.name}
                  aria-label={t.name}
                  aria-current={t.order === tier.order ? "page" : undefined}
                  data-idle={plays.some((p) => p.tierOrder === t.order) ? undefined : true}
                >
                  <RankIcon tier={t} size={28} />
                </Link>
              ) : (
                <span key={t.slug} title={t.name + ", no maps yet"}>
                  <RankIcon tier={t} size={28} />
                </span>
              ),
            )}
          </nav>
        </div>

        <section
          className="pk pk-lg"
          style={{ "--pack": tier.color, "--fill": tierFill(tier) } as CSSProperties}
        >
          <div className="pk-top">
            <RankIcon className="pk-icon" tier={tier} size={64} />
            <div className="pk-who">
              <h1>{tier.name}</h1>
              <span className="pk-kind">{player.username}</span>
            </div>
            {best ? <GradeLetter grade={best} /> : null}
          </div>
          <div className="pk-bar">
            <i style={{ width: (maps.length ? (cleared.length / maps.length) * 100 : 0) + "%" }} />
          </div>
          <span className="pk-count">
            {maps.length ? cleared.length + " / " + maps.length + " cleared" : "No maps yet"}
          </span>
        </section>
      </div>

      {maps.length ? (
        <div className="pk-toolbar">
          <span className="small">
            {maps.length} {maps.length === 1 ? "map" : "maps"}, hardest first
          </span>
          <ViewSwitch view={view} />
        </div>
      ) : null}

      {maps.length && view === "grid" ? (
        <div className="tile-grid">
          {maps.map((m) => {
            const play = byEntry.get(m.entryId);
            return (
              <MapTile
                key={m.entryId}
                map={m}
                grade={play?.grade}
                misses={play?.missCount}
                muted={!play}
              />
            );
          })}
        </div>
      ) : maps.length ? (
        <div className="review-list" style={{ "--pack": tier.color } as CSSProperties}>
          {maps.map((m) => {
            const play = byEntry.get(m.entryId);
            return (
              <BankCard
                key={m.entryId}
                map={m}
                tone={play ? undefined : "muted"}
                score={
                  play ? <Score play={play} /> : <span className="mapcard-score-none">Not cleared</span>
                }
              />
            );
          })}
        </div>
      ) : (
        <p className="small">No maps in this pack yet.</p>
      )}
    </div>
  );
}

/** A score as a play row shows it: grade, accuracy and misses, then EXP. */
function Score({ play: p }: { play: ShownPlay<ProfilePlay> }) {
  const top = p.places[0];
  return (
    <>
      <GradeLetter grade={p.grade} />
      <span className="mapcard-score-acc">
        {p.accuracy != null ? p.accuracy.toFixed(2) + "%" : NONE}
        <br />
        {p.missCount === 1 ? "1 miss" : p.missCount + " misses"}
      </span>
      <span className="mapcard-score-exp">
        <b>{fmt(p.exp)}</b>
        <span
          data-counts={top ? true : undefined}
          title={p.places.map((x) => "#" + x.place + " " + shortCategory(x.category)).join(", ") || undefined}
        >
          {top ? "#" + top.place + " " + shortCategory(top.category) : "EXP"}
          {p.places.length > 1 ? " +" + (p.places.length - 1) : null}
        </span>
      </span>
    </>
  );
}
