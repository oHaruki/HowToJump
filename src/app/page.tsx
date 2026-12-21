import type { CSSProperties } from "react";
import Link from "next/link";
import { auth } from "@/lib/auth";
import {
  getBankStats, getDailyBoard, getDailyMap, getGains, getRankings, getRecentEntries, getRecommendations, getTierCounts, type BankRow,
  type DailyMap, type DailyScore,
} from "@/lib/queries";
import { ModIcons, mapHref, packHref } from "@/components/ui";
import { RankIcon } from "@/components/RankIcon";
import { ViewLink } from "@/components/ViewLink";
import { Countdown } from "@/components/Countdown";
import { ForYou } from "@/components/ForYou";
import { dayEnd } from "@/lib/daily";
import { TIERS, tierByOrder, type Tier } from "@/lib/tiers";

export const dynamic = "force-dynamic";

/** One large card and seven small ones. */
const FRESH = 8;
const BOARD = 10;

/** Each pack's colour as text on the dark page, lifted where the pack's own is too dark to read. */
const TEXT: Record<string, string> = {
  stone: "#9a9a9a", copper: "#e0712a", iron: "#9aa3a7", bronze: "#c4824a",
  silver: "#c9c9c9", gold: "#f0d959", platinum: "#e5e4e2", titanium: "#8fa9b8",
  rhodonite: "#f19bc2", topaz: "#ffb84d", ruby: "#f0566e", sapphire: "#5fa6ff",
  emerald: "#4ef399", amethyst: "#bd86e0", diamond: "#a2f0ff", goat: "#c7e9e4",
};
const text = (t: Tier | null | undefined) => (t ? TEXT[t.slug] ?? t.color : "#a7aab1");

const STEPS = [
  { id: "log-in", color: "#f19bc2", title: "Sign in with osu!", line: "That is the whole sign up. No forms, no screenshots." },
  { id: "find-a-map", color: "#5fa6ff", title: "Pick a map", line: "Find one in a pack you can almost clear." },
  { id: "play", color: "#4ef399", title: "Play it in osu!", line: "Stable or lazer, with the mods it is banked under." },
  { id: "get-exp", color: "#ffb84d", title: "Collect EXP", line: "About a minute later the score is on your profile." },
];
const PLACES = [
  { stroke: "#f0d959", glow: "#f0d95926" },
  { stroke: "#c9c9c9", glow: "#c9c9c91f" },
  { stroke: "#c4824a", glow: "#c4824a1f" },
];

const fmt = (n: number) => Math.round(n).toLocaleString("en");
const cover = (setId: number | null) =>
  setId ? "https://assets.ppy.sh/beatmaps/" + setId + "/covers/cover.jpg" : null;
const mapLine = (m: BankRow) =>
  [m.version ? "[" + m.version + "]" : "", m.mapper].filter(Boolean).join(" · ");

/** A map's cover, or a plain block where it has none. */
function Art({ m }: { m: BankRow }) {
  const src = cover(m.osuBeatmapsetId);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="fresh-art" src={src} alt="" loading="lazy" />
  ) : (
    <span className="fresh-art" />
  );
}

export default async function OverviewPage() {
  const [session, counts, stats, latest, board, daily] = await Promise.all([
    auth(),
    getTierCounts(),
    getBankStats(),
    getRecentEntries(FRESH),
    getRankings("main"),
    getDailyMap(),
  ]);
  const [recs, gains, dailyTop] = await Promise.all([
    session?.userId ? getRecommendations(session.userId) : null,
    session?.userId ? getGains(session.userId) : [],
    daily ? getDailyBoard(daily.day, daily.map.entryId, 3) : [],
  ]);
  const [big, ...small] = latest;
  const top = board.rows.slice(0, BOARD);
  // Second, first, third: the leader stands in the middle.
  const podium = [top[1], top[0], top[2]].filter(Boolean);
  const heroCover = daily ? cover(daily.map.osuBeatmapsetId) : null;

  return (
    <div className="home rise-in">
      <section className="home-hero">
        <div className="home-hero-bg" aria-hidden="true">
          {heroCover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={heroCover} alt="" />
          ) : null}
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="home-art"
          src="/hero-render.webp"
          alt="Anime girl in a dark coat, art by MeiQuing"
          width={691}
          height={900}
        />
        <div className="home-copy">
          <h1>
            Ranked
            <br />
            osu! Aim
          </h1>
          <p>
            Sixteen packs of aim maps, graded only on how often you miss. Play one in osu! and the
            score shows up here a minute later.
          </p>
          <div className="home-cta">
            <ViewLink className="home-btn" href="/how-to-play">
              <span className="home-btn-label">How to play</span>
            </ViewLink>
            <Link className="home-more" href="/maps">
              Browse {fmt(stats.total)} maps <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
        {daily ? <DailyCard daily={daily} top={dailyTop} /> : null}
      </section>

      <section className="home-band home-ladder-band" aria-label="The ladder">
        <div className="home-head">
          <h2>Sixteen steps, Stone to GOAT</h2>
          <Link href="/ladder">
            What each pack pays <span aria-hidden="true">→</span>
          </Link>
        </div>
        <div className="home-ladder">
          <span className="home-rail" />
          {TIERS.map((t) => (
            <Link
              key={t.slug}
              href={session?.osuUserId ? packHref(session.osuUserId, t.slug) : "/maps?pack=" + t.slug}
            >
              <RankIcon tier={t} size={72} />
              <b style={{ color: text(t) }}>{t.name}</b>
              <span>{counts.get(t.order) ?? 0}</span>
            </Link>
          ))}
        </div>
      </section>

      {recs ? <ForYou initial={recs} gains={gains} className="home-band home-for-you" /> : null}

      {big ? (
        <section className="home-band home-fresh-band">
          <div className="home-head">
            <h2>Fresh in the bank</h2>
            <Link href="/maps?sort=newest">
              All maps <span aria-hidden="true">→</span>
            </Link>
          </div>
          <div className="home-fresh">
            <Link className="fresh fresh-big" href={mapHref(big.osuBeatmapId, big.mod)}>
              <Art m={big} />
              <span className="fresh-big-body">
                <RankIcon tier={tierByOrder(big.tierOrder)} size={84} title={tierByOrder(big.tierOrder)?.name} />
                <span className="fresh-names">
                  <b>{big.title}</b>
                  <span>{mapLine(big)}</span>
                </span>
                <span className="fresh-big-stats">
                  <b>{big.stars?.toFixed(2)}★</b>
                  <span>
                    {big.bpm != null ? Math.round(big.bpm) + " bpm · " : ""}
                    {big.drain}
                  </span>
                </span>
              </span>
            </Link>
            {small.map((m) => {
              const tier = tierByOrder(m.tierOrder);
              return (
                <Link key={m.entryId} className="fresh" href={mapHref(m.osuBeatmapId, m.mod)}>
                  <span className="fresh-top">
                    <Art m={m} />
                  </span>
                  <RankIcon className="fresh-icon" tier={tier} size={46} title={tier?.name} />
                  <span className="fresh-body">
                    <b>{m.title}</b>
                    <span className="fresh-sub">{mapLine(m)}</span>
                    <span className="fresh-stats">
                      <span style={{ color: text(tier) }}>{tier?.name}</span>
                      <span>{m.stars?.toFixed(2)}★</span>
                      <span>{m.drain}</span>
                      {m.mod !== "NM" ? <ModIcons mod={m.mod} /> : null}
                    </span>
                  </span>
                </Link>
              );
            })}
            <Link className="fresh fresh-more" href="/maps">
              <b>{fmt(Math.max(0, stats.total - latest.length))}</b>
              <span>
                more maps in the bank <span aria-hidden="true">→</span>
              </span>
            </Link>
          </div>
        </section>
      ) : null}

      {top.length ? (
        <section className="home-band home-board">
          <div>
            <div className="home-head">
              <h2>Top of the board</h2>
            </div>
            <ol className="podium">
              {podium.map((p) => {
                const tier = tierByOrder(p.tierOrder);
                const place = PLACES[p.rank - 1];
                return (
                  <li key={p.userId}>
                    <Link
                      href={"/u/" + p.osuUserId}
                      data-first={p.rank === 1 || undefined}
                      style={{ "--place": place.stroke, "--glow": place.glow } as CSSProperties}
                    >
                      <i>{p.rank}</i>
                      {p.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="podium-av" src={p.avatarUrl} alt="" loading="lazy" />
                      ) : (
                        <span className="podium-av" />
                      )}
                      <b>{p.username}</b>
                      <span className="podium-level" style={{ color: text(tier) }}>
                        <RankIcon tier={tier} size={22} />
                        {tier?.name ?? "Unranked"}
                      </span>
                      <span className="podium-exp">{fmt(p.exp)} EXP</span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </div>
          <ol className="board-rest" start={4}>
            {top.slice(3).map((p) => {
              const tier = tierByOrder(p.tierOrder);
              return (
                <li key={p.userId}>
                  <Link href={"/u/" + p.osuUserId}>
                    <i>{p.rank}</i>
                    <b>{p.username}</b>
                    <RankIcon tier={tier} size={24} title={tier?.name ?? "Unranked"} />
                    <span className="board-exp">{fmt(p.exp)}</span>
                  </Link>
                </li>
              );
            })}
            <li className="board-all">
              <Link href="/leaderboard">
                Full leaderboard <span aria-hidden="true">→</span>
              </Link>
            </li>
          </ol>
        </section>
      ) : null}

      <section className="home-steps" aria-label="How to play">
        <ol>
          {STEPS.map((s, i) => (
            <li key={s.id}>
              <Link href={"/how-to-play#" + s.id} style={{ "--step": s.color } as CSSProperties}>
                <i>{i + 1}</i>
                <b>{s.title}</b>
                <span>{s.line}</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/** The map of the day, over the foot of the art. */
function DailyCard({ daily, top }: { daily: DailyMap; top: DailyScore[] }) {
  const m = daily.map;
  const tier = tierByOrder(m.tierOrder);
  const href = mapHref(m.osuBeatmapId, m.mod);
  const stats = [
    ["Stars", m.stars?.toFixed(2)],
    ["BPM", m.bpm != null ? Math.round(m.bpm) : null],
    ["Length", m.drain],
    ["AR", m.ar != null ? +m.ar.toFixed(1) : null],
    ["CS", m.cs != null ? +m.cs.toFixed(1) : null],
  ] as const;
  return (
    <article className="home-daily" style={{ "--accent": text(tier) } as CSSProperties}>
      <Link className="home-daily-art" href={href} tabIndex={-1} aria-hidden="true">
        <Art m={m} />
      </Link>
      <div className="home-daily-head">
        <span className="home-daily-label">Map of the day</span>
        <span className="home-daily-next">
          Next in <Countdown end={dayEnd(daily.day)} />
        </span>
      </div>
      <Link className="home-daily-name" href={href}>
        <RankIcon tier={tier} size={52} title={tier?.name} />
        <span>
          <b>{m.title}</b>
          <span>
            <span style={{ color: text(tier) }}>{tier?.name}</span> · {mapLine(m)}
          </span>
        </span>
        {m.mod !== "NM" ? <ModIcons mod={m.mod} /> : null}
      </Link>
      <dl className="home-daily-stats">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? "–"}</dd>
          </div>
        ))}
      </dl>
      {top.length ? (
        <ol className="home-daily-top">
          {top.map((s) => (
            <li key={s.userId}>
              <i>{s.rank}</i>
              <Link href={"/u/" + s.osuUserId}>{s.username}</Link>
              <span>{s.missCount === 1 ? "1 miss" : s.missCount + " misses"}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="home-daily-foot">
        <a className="home-daily-play" href={"osu://b/" + m.osuBeatmapId}>
          Play in osu!
        </a>
        <Link className="home-daily-page" href="/daily">
          Leaderboard <span aria-hidden="true">→</span>
        </Link>
        {daily.players ? (
          <span className="home-daily-meta">
            {daily.players} {daily.players === 1 ? "player" : "players"} today
          </span>
        ) : null}
      </div>
    </article>
  );
}
