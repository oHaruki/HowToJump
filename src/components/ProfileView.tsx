import type { CSSProperties } from "react";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { userLevels, userTierProgress, users } from "@/lib/schema";
import {
  RANKING_PAGE_SIZE, getChangesSinceSeen, getLevelHistory, getProfilePlays, getRankHistory, getRankOf, getTierCounts,
} from "@/lib/queries";
import { GRADE_RULES } from "@/lib/grading";
import { BEST_PLAYS, MAIN_BEST, MAIN_LEVEL, levelValue } from "@/lib/levels";
import { PROFILE_SCOPES, playsIn, profileLists, readSnapshot, snapshotOf } from "@/lib/progress";
import { CATEGORIES, TIERS, shortCategory, tierByOrder, tierFill } from "@/lib/tiers";
import { Flag, GradeLetter, packHref } from "@/components/ui";
import { LevelBar, SkillRadar } from "@/components/LevelView";
import { LevelChart } from "@/components/LevelChart";
import { everyDay } from "@/lib/history";
import { dayKey } from "@/lib/daily";
import { LevelUp, type EarnedPlay } from "@/components/LevelUp";
import { Medal } from "@/components/Medal";
import { RankIcon } from "@/components/RankIcon";
import { achievements, reachedSince, type AchievementState, type PackLevel } from "@/lib/achievements";
import { LiveRefresh } from "@/components/LiveRefresh";
import { PlayFilter } from "@/components/PlayFilter";
import { PlayList } from "@/components/PlayList";
import { PlayTabs } from "@/components/PlayTabs";
import type { PlayView } from "@/components/PlayRow";
import { timeAgo } from "@/lib/time";
import { SyncButton } from "@/components/SyncButton";
import { Banner, Particles } from "@/components/Banner";
import { PlayerName } from "@/components/PlayerName";
import { balanceOf, unlocksOf, wornLook } from "@/lib/wallet";

const fmt = (n: number) => Math.round(n).toLocaleString("en");

/** The pack marks spelled out, in the order every pack shows them. */
const PACK_LEGEND: Array<[PackLevel, string]> = [
  ["pass", "Pass one"],
  ["tier", "Pass half"],
  ["true", "Pass all"],
  ["plus", "Half at B-"],
  ["trueplus", "All at B-"],
  ["perfect", "All full combo"],
];

/** What a medal's hover says: its name, its rule, and how far along it is. */
const medalLabel = (m: AchievementState) =>
  m.name + ": " + m.rule + (m.at ? " (earned)" : " (" + m.have + " of " + m.need + ")");

/** The grades a profile counts, SSS down to B-, one family to a group. */
const GRADE_TALLY = [
  ["SSS", "SS", "S"],
  ["A+", "A", "A-"],
  ["B+", "B", "B-"],
];

/**
 * A player's profile, osu! style. The owner's own view, at /me, adds what
 * only makes sense to them: the level up popup, Sync now, the page keeping
 * itself fresh, and scores marked new since they last looked. Everyone else,
 * arriving from a leaderboard, sees the same page without those. A
 * `category` narrows the top plays to that category's. `compare` adds a
 * link that sets the player against the viewer.
 */
export async function ProfileView({
  userId,
  owner,
  category = null,
  compare = false,
}: {
  userId: number;
  owner: boolean;
  category?: string | null;
  compare?: boolean;
}) {
  const renderedAt = new Date();
  // One round trip: nothing in the batch needs the player's own row.
  const [[me], packRows, plays, levelRows, standing, packSizes, readjusted, levelDays, ranks] = await Promise.all([
    db.select().from(users).where(eq(users.id, userId)),
    db.select().from(userTierProgress).where(eq(userTierProgress.userId, userId)),
    getProfilePlays(userId),
    db.select().from(userLevels).where(eq(userLevels.userId, userId)),
    getRankOf(userId, MAIN_LEVEL),
    getTierCounts(),
    owner ? getChangesSinceSeen(userId) : [],
    getLevelHistory(userId),
    getRankHistory(userId),
  ]);

  // Where the player is, and, for the owner, where they were when they last looked.
  const current = snapshotOf(levelRows);
  const previous = owner ? readSnapshot(me?.progressSeen) : null;
  const seenAt = owner ? (me?.progressSeenAt ?? null) : null;
  const main = current[MAIN_LEVEL];
  const mainTier = tierByOrder(main.tierOrder);
  const [unlocks, points] = await Promise.all([
    unlocksOf(userId, main.tierOrder),
    owner ? balanceOf(userId) : null,
  ]);
  const look = wornLook(me?.look, unlocks);

  // Newest first for the history, by what they are worth for the top plays,
  // the second under the same order their places are numbered in.
  const lists = profileLists(plays, seenAt);
  const { recent: views, top }: { recent: PlayView[]; top: PlayView[] } = lists;
  const topShown = playsIn(top, category);
  const perCategory = Object.fromEntries(CATEGORIES.map((c) => [c, playsIn(top, c).length]));
  const kind = category ? shortCategory(category) + " " : "";

  // What the level up popup explains: every score since the last look.
  const earned: EarnedPlay[] = lists.recent
    .flatMap((p) => (p.fresh ? [{ ...p, fresh: p.fresh }] : []))
    .sort((a, b) => b.exp - a.exp);

  // Every achievement and where the player stands on it, and for the owner,
  // the ones reached since the last look.
  const medals = achievements(plays, packSizes);
  const medalsWon = medals.filter((m) => m.at).length;
  const packMedals = (order: number) => medals.filter((m) => m.group === "pack" && m.tierOrder === order);
  const newMedals = previous && seenAt ? reachedSince(medals, seenAt) : [];

  const today = dayKey(renderedAt);
  const overTime = [MAIN_LEVEL, ...CATEGORIES].flatMap((scope) => {
    const days = everyDay(levelDays.filter((d) => d.scope === scope), today);
    if (!days.some((d) => d.exp > 0)) return [];
    return [{
      label: scope === MAIN_LEVEL ? "Main" : shortCategory(scope),
      days,
      ranks: ranks.filter((r) => r.scope === scope),
    }];
  });
  const freshCount = views.filter((v) => v.fresh).length;
  const clears = packRows.reduce((n, p) => n + p.entriesCleared, 0);
  const packsTouched = packRows.filter((p) => p.entriesCleared > 0).length;
  const hardest = tierByOrder(plays.reduce((m, p) => Math.max(m, p.tierOrder), 0));
  const byPack = new Map(packRows.map((p) => [p.tierOrder, p]));
  const banner = top[0];
  const checks = [me?.lastSyncedAt, me?.playCountCheckedAt].filter((d): d is Date => d != null);
  const lastChecked = checks.length ? new Date(Math.max(...checks.map((d) => d.getTime()))) : null;

  return (
    <div className="view">
      <LiveRefresh />
      {owner ? (
        <>
          <LevelUp
            before={previous ?? snapshotOf([])}
            after={current}
            scopes={PROFILE_SCOPES.map((scope) => ({
              scope,
              label: scope === MAIN_LEVEL ? "Main level" : shortCategory(scope),
            }))}
            newScores={views.filter((v) => v.fresh === "new").length}
            improved={views.filter((v) => v.fresh === "improved").length}
            earned={earned}
            readjusted={previous ? readjusted : []}
            medals={newMedals.map((m) => ({
              id: m.id,
              name: m.name,
              rule: m.rule,
              art: m.art,
              tierOrder: m.tierOrder,
            }))}
            firstLook={!previous}
            renderedAt={renderedAt.toISOString()}
          />
        </>
      ) : null}

      <header
        className="pf-head"
        style={
          {
            "--tier": mainTier ? mainTier.color : "#777",
            "--art-fill":
              "linear-gradient(120deg, color-mix(in srgb, " +
              (mainTier ? mainTier.color : "#777") +
              " 24%, var(--bg-d)), var(--bg-b))",
          } as CSSProperties
        }
      >
        {look.banner && look.b1 && look.b2 && look.seed ? (
          <div className="pf-art has-banner">
            <Banner id={look.banner} c1={look.b1} c2={look.b2} seed={look.seed} uid="pf" />
            <div className="pf-shade" />
            {look.effect ? <Particles kind={look.effect} count={18} /> : null}
          </div>
        ) : (
        <div className="pf-art">
          {banner?.osuBeatmapsetId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={"https://assets.ppy.sh/beatmaps/" + banner.osuBeatmapsetId + "/covers/cover.jpg"}
              alt=""
              decoding="async"
            />
          ) : null}
          {look.effect ? <Particles kind={look.effect} count={18} /> : null}
        </div>
        )}
        <div className="pf-head-in">
          <div className="pf-top">
            <div className="pf-id">
              {me?.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="pf-avatar" src={me.avatarUrl} alt="" />
              ) : (
                <span className="pf-avatar" />
              )}
              <div className="pf-who">
                <h1 className="pf-name">
                  <PlayerName name={me?.username ?? ""} look={look} />
                </h1>
                <div className="pf-meta">
                  {standing ? (
                    <Link
                      className="chip pf-rank"
                      href={
                        "/leaderboard" +
                        (standing.rank > RANKING_PAGE_SIZE
                          ? "?page=" + Math.ceil(standing.rank / RANKING_PAGE_SIZE)
                          : "")
                      }
                    >
                      #{fmt(standing.rank)} on the leaderboard
                    </Link>
                  ) : null}
                  {points != null ? (
                    <Link className="chip" href="/shop" title="Spend them in the shop">
                      {fmt(points)} points
                    </Link>
                  ) : null}
                  {me?.countryCode ? (
                    <span className="chip">
                      <Flag code={me.countryCode} />
                      {me.countryCode}
                    </span>
                  ) : null}
                  {me?.globalRank ? (
                    <span className="chip">#{fmt(me.globalRank)} global in osu!</span>
                  ) : null}
                  <a
                    className="chip"
                    href={"https://osu.ppy.sh/users/" + me?.osuUserId}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    osu! profile ↗
                  </a>
                  {me?.createdAt ? (
                    <span className="small">
                      Tracked since{" "}
                      {me.createdAt.toLocaleDateString("en", { month: "short", year: "numeric" })}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="pf-sync">
              {owner ? (
                <span className="live" title="This page checks for new scores every minute">
                  <i />
                  Live
                </span>
              ) : null}
              {/* When the site last looked for new plays, which is every
                  minute, rather than when it last found some to fetch. */}
              {lastChecked ? <span className="small">Checked {timeAgo(lastChecked)}</span> : null}
              {owner ? <SyncButton /> : null}
              {compare && me ? (
                <Link className="btn btn-sm" href={"/rivals/" + me.osuUserId}>Compare with me</Link>
              ) : null}
            </div>
          </div>

          <LevelBar size="lg" label="Main level" level={main} />
        </div>
      </header>

      <div className="stat-strip">
        <div className="stat">
          <b>{fmt(main.exp)}</b>
          <span>total EXP</span>
        </div>
        <div className="stat">
          <b>{fmt(clears)}</b>
          <span>maps cleared</span>
        </div>
        <div className="stat">
          <b>{fmt(plays.filter((p) => p.isFc).length)}</b>
          <span>full combos</span>
        </div>
        <div className="stat">
          <b>{packsTouched} / {TIERS.length}</b>
          <span>packs touched</span>
        </div>
        <div className="stat">
          <b className="pf-hardest">
            {hardest ? (
              <>
                <RankIcon tier={hardest} size={34} />
                {hardest.name}
              </>
            ) : (
              "·"
            )}
          </b>
          <span>hardest clear</span>
        </div>
      </div>

      <div className="pf-grades">
        {GRADE_TALLY.map((family) => (
          <div className="pf-grade-family" key={family[0]}>
            {family.map((grade) => (
              <span className="pf-grade" key={grade}>
                <GradeLetter grade={grade} />
                <b className="num">{plays.filter((p) => p.grade === grade).length}</b>
              </span>
            ))}
          </div>
        ))}
      </div>

      <section className="stack-lg">
        <div className="section-head">
          <h2>Six ways to aim</h2>
          <p className="small">
            Each category adds up the best {BEST_PLAYS} plays in it, and a map in two
            categories counts toward both. The main level is the average of your best{" "}
            {MAIN_BEST}.
          </p>
        </div>
        <div className="pf-skills">
          <div className="box pf-radar">
            <SkillRadar
              axes={CATEGORIES.map((c) => ({
                label: shortCategory(c),
                value: levelValue(current[c]),
              }))}
            />
          </div>
          <div className="box pf-cats">
            {CATEGORIES.map((c) => (
              <LevelBar key={c} label={shortCategory(c)} level={current[c]} />
            ))}
          </div>
        </div>
      </section>

      {overTime.length ? (
        <section className="stack-lg">
          <div className="section-head">
            <h2>Progress over time</h2>
          </div>
          <LevelChart levels={overTime} country={me?.countryCode ?? null} />
        </section>
      ) : null}

      <section className="stack">
        <PlayTabs
          tabs={[
            {
              label: "Top plays",
              note: category
                ? "Ranked by EXP. The best " + BEST_PLAYS + " make up the " +
                  shortCategory(category) + " level."
                : "Ranked by EXP. The ones counting toward a level show their place in it.",
              aside: <PlayFilter category={category} total={top.length} counts={perCategory} />,
              content: (
                <PlayList
                  key={category ?? ""}
                  plays={topShown}
                  userId={userId}
                  list="top"
                  category={category}
                  empty={
                    owner
                      ? "No " + kind + "plays yet. Play any " + kind + "map from the bank."
                      : "No " + kind + "plays yet."
                  }
                />
              ),
            },
            {
              label: "Recent plays",
              note: "Picked up from osu! within a minute of being set.",
              badge: freshCount ? freshCount + " new" : undefined,
              content: (
                <PlayList
                  plays={views}
                  userId={userId}
                  list="recent"
                  empty={
                    owner ? "Nothing yet. Scores show up here a minute after you set them." : "Nothing yet."
                  }
                />
              ),
            },
          ]}
        />
      </section>

      <section className="stack-lg">
        <div className="section-head">
          <h2>Achievements</h2>
          <p className="small">
            {medalsWon} of {medals.length} earned. Each pack&apos;s own six are on its tile below.
          </p>
        </div>
        <div className="ach-grid">
          {medals
            .filter((m) => m.group !== "pack")
            .map((m) => (
              <div className="ach" key={m.id} data-earned={m.at ? true : undefined}>
                <Medal art={m.art} tierOrder={m.tierOrder} earned={Boolean(m.at)} size={52} />
                <div className="ach-text">
                  <b>{m.name}</b>
                  <span>{m.rule}</span>
                  <small>{m.at ? "Earned " + timeAgo(m.at) : "Not yet"}</small>
                </div>
              </div>
            ))}
        </div>
      </section>

      <section className="stack-lg">
        <div className="section-head">
          <h2>Through the packs</h2>
          <p className="small">Open a pack to see every map in it and the score on each.</p>
        </div>
        <div className="pk-legend">
          {PACK_LEGEND.map(([level, text]) => (
            <span key={level}>
              <Medal art={level} tierOrder={mainTier?.order ?? TIERS[0].order} earned size={18} />
              {text}
            </span>
          ))}
        </div>
        <div className="pf-packs">
          {TIERS.map((t) => {
            const p = byPack.get(t.order);
            const total = packSizes.get(t.order) ?? 0;
            const done = p?.entriesCleared ?? 0;
            const best = GRADE_RULES.find((g) => g.sortOrder === p?.bestGradeRank);
            return (
              <Link
                className="pk"
                key={t.slug}
                href={packHref(me?.osuUserId, t.slug)}
                data-idle={done ? undefined : true}
                style={{ "--pack": t.color, "--fill": tierFill(t) } as CSSProperties}
              >
                <div className="pk-top">
                  <RankIcon className="pk-icon" tier={t} size={34} />
                  <span className="pk-name">{t.name}</span>
                  {best ? <GradeLetter grade={best.grade} /> : null}
                </div>
                <div className="pk-bar">
                  <i style={{ width: (total ? (done / total) * 100 : 0) + "%" }} />
                </div>
                <div className="pk-foot">
                  <span className="pk-count">
                    {total ? done + " / " + total + " cleared" : "No maps yet"}
                  </span>
                  <span className="pk-medals">
                    {packMedals(t.order).map((m) => (
                      <Medal
                        key={m.id}
                        art={m.art}
                        tierOrder={m.tierOrder}
                        earned={Boolean(m.at)}
                        size={18}
                        label={medalLabel(m)}
                      />
                    ))}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
