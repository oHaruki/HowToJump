import type { CSSProperties, ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { MAIN_LEVEL, progressText } from "@/lib/levels";
import {
  getPlayerTallies, getRankOf, getRankedCountries, getRankings, getTopPlays, type PlayerTally, type RankingRow,
  type TopPlay,
} from "@/lib/queries";
import {
  CATEGORIES, categoryBySlug, categorySlug, shortCategory, tierByOrder, tierFill,
} from "@/lib/tiers";
import { RankIcon } from "@/components/RankIcon";
import { Flag, GradeLetter, SectionHead, mapHref } from "@/components/ui";
import { BankPager } from "@/components/BankPager";
import { BoardFilters } from "@/components/BoardFilters";
import { LiveRefresh } from "@/components/LiveRefresh";
import { cleanLook } from "@/lib/cosmetics";
import { Banner } from "@/components/Banner";
import "./leaderboard.css";
import { PlayerName } from "@/components/PlayerName";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Leaderboard" };

const fmt = (n: number) => Math.round(n).toLocaleString("en");

const NO_TALLY: PlayerTally = { clears: 0, fcs: 0, sss: 0, ss: 0, s: 0 };

/** Players ranked by their EXP, or single plays ranked by theirs. */
type View = "players" | "scores";

/** A name search and a country, either empty. The search is for players only. */
type Filter = { q: string; country: string | null };

/** A board's URL. Players and the main board live at the bare URL. */
function boardQuery(view: View, category: string | null, { q: name, country }: Filter): string {
  const q = new URLSearchParams();
  if (view === "scores") q.set("view", "scores");
  if (category) q.set("board", categorySlug(category));
  if (country) q.set("country", country);
  if (name && view === "players") q.set("q", name);
  return q.toString();
}

const boardHref = (view: View, category: string | null, filter: Filter) => {
  const q = boardQuery(view, category, filter);
  return q ? "/leaderboard?" + q : "/leaderboard";
};

/**
 * The EXP leaderboards, laid out like osu!'s rankings. Players ranks each
 * player by their level's EXP; Scores ranks every play by what it earned.
 * Both read the main level by default, or one category. Your own row is
 * highlighted, and pinned below the table when it is on another page. A
 * country narrows either board to its players, and a name finds one.
 */
export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; board?: string; view?: string; q?: string; country?: string }>;
}) {
  const sp = await searchParams;
  const category = categoryBySlug(sp.board);
  const view: View = sp.view === "scores" ? "scores" : "players";
  const page = Number(sp.page) || 1;
  const filter: Filter = {
    q: typeof sp.q === "string" ? sp.q.trim().slice(0, 40) : "",
    country: typeof sp.country === "string" && /^[A-Z]{2}$/.test(sp.country) ? sp.country : null,
  };
  const [session, countries] = await Promise.all([auth(), getRankedCountries()]);
  const me = session?.userId ?? null;

  const nav = (
    <div className="stack">
      <ViewSwitch view={view} category={category} filter={filter} />
      <BoardSwitch view={view} current={category} filter={filter} />
      <BoardFilters countries={countries} search={view === "players"} />
    </div>
  );

  return (
    <div className="view">
      <LiveRefresh />
      <SectionHead
        title={category ? shortCategory(category) + " Leaderboard" : "Project Aim Leaderboard"}
      />
      {view === "scores" ? (
        <ScoresBoard category={category} page={page} me={me} nav={nav} filter={filter} />
      ) : (
        <PlayersBoard category={category} page={page} me={me} nav={nav} filter={filter} />
      )}
    </div>
  );
}

function ViewSwitch({ view, category, filter }: { view: View; category: string | null; filter: Filter }) {
  const views: Array<{ view: View; label: string }> = [
    { view: "players", label: "Players" },
    { view: "scores", label: "Scores" },
  ];
  return (
    <nav className="tabs tabs-lg" aria-label="Rank by">
      {views.map((v) => (
        <Link
          key={v.view}
          href={boardHref(v.view, category, filter)}
          scroll={false}
          aria-current={v.view === view ? "page" : undefined}
        >
          {v.label}
        </Link>
      ))}
    </nav>
  );
}

/** The main board, then one per category. */
function BoardSwitch({ view, current, filter }: { view: View; current: string | null; filter: Filter }) {
  const boards = [
    { label: "Main", category: null as string | null },
    ...CATEGORIES.map((c) => ({ label: shortCategory(c), category: c })),
  ];
  return (
    <nav className="tabs" aria-label="Leaderboards">
      {boards.map((b) => (
        <Link
          key={b.label}
          href={boardHref(view, b.category, filter)}
          scroll={false}
          aria-current={b.category === current ? "page" : undefined}
        >
          {b.label}
        </Link>
      ))}
    </nav>
  );
}

type BoardProps = {
  category: string | null;
  page: number;
  me: number | null;
  nav: ReactNode;
  filter: Filter;
};

async function PlayersBoard({ category, page, me, nav, filter }: BoardProps) {
  const scope = category ?? MAIN_LEVEL;
  const [board, mine] = await Promise.all([
    getRankings(scope, page, filter),
    me && !filter.q ? getRankOf(me, scope, filter.country) : null,
  ]);
  const mineShown = !!mine && board.rows.some((r) => r.userId === mine.userId);
  const tallies = await getPlayerTallies(
    [...board.rows.map((r) => r.userId), ...(mine && !mineShown ? [mine.userId] : [])],
    category ?? undefined,
  );

  return (
    <>
      <div className="stack-lg">
        {nav}
        {board.rows.length ? (
          <RankTable rows={board.rows} tallies={tallies} me={me} />
        ) : (
          <p className="small">
            {filter.q
              ? "No player on this board has “" + filter.q + "” in their name."
              : filter.country
              ? "Nobody from this country has EXP here yet."
              : category
              ? "Nobody has EXP in " + category + " yet. Play any of its maps to be the first."
              : "Nobody has EXP here yet. Play any map from the bank to be the first."}
          </p>
        )}
      </div>

      {mine && !mineShown ? (
        <div className="stack">
          <span className="lbl">Your place</span>
          <RankTable rows={[mine]} tallies={tallies} me={mine.userId} />
        </div>
      ) : null}

      <BankPager
        basePath="/leaderboard"
        page={board.page}
        pageCount={board.pageCount}
        total={board.total}
        pageSize={board.pageSize}
        query={boardQuery("players", category, filter)}
        noun={["player", "players"]}
      />
    </>
  );
}

async function ScoresBoard({ category, page, me, nav, filter }: BoardProps) {
  const board = await getTopPlays(category, page, me, filter.country);
  const mineShown = !!board.mine && board.rows.some((r) => r.scoreId === board.mine!.scoreId);

  return (
    <>
      <div className="stack-lg">
        {nav}
        {board.rows.length ? (
          <ScoreTable rows={board.rows} me={me} />
        ) : (
          <p className="small">
            {filter.country
              ? "Nobody from this country has a score here yet."
              : category
              ? "Nobody has a score in " + category + " yet. Play any of its maps to be the first."
              : "Nobody has a score here yet. Play any map from the bank to be the first."}
          </p>
        )}
      </div>

      {board.mine && !mineShown ? (
        <div className="stack">
          <span className="lbl">Your best play</span>
          <ScoreTable rows={[board.mine]} me={me} />
        </div>
      ) : null}

      <BankPager
        basePath="/leaderboard"
        page={board.page}
        pageCount={board.pageCount}
        total={board.total}
        pageSize={board.pageSize}
        query={boardQuery("scores", category, filter)}
        noun={["score", "scores"]}
      />
    </>
  );
}

function Avatar({ url }: { url: string | null }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="av" src={url} alt="" loading="lazy" />
  ) : (
    <span className="av" />
  );
}

/** A count in the stats columns, dimmed when it is zero. */
function Stat({ n }: { n: number }) {
  return <td className={"r hide-sm" + (n ? "" : " b-zero")}>{fmt(n)}</td>;
}

/** A player's banner, faded behind their row. */
function RowBanner({ look, uid }: { look: unknown; uid: string }) {
  const l = cleanLook(look);
  if (!l.banner || !l.b1 || !l.b2 || !l.seed) return null;
  return (
    <span className="lb-ban" aria-hidden="true">
      <Banner id={l.banner} c1={l.b1} c2={l.b2} seed={l.seed} uid={uid} still />
    </span>
  );
}

function RankTable({
  rows,
  tallies,
  me,
}: {
  rows: RankingRow[];
  tallies: Map<number, PlayerTally>;
  me: number | null;
}) {
  return (
    <div className="table-wrap lb-wrap">
      <table className="board lb">
        <thead>
          <tr>
            <th className="b-rank">#</th>
            <th>Player</th>
            <th>Level</th>
            <th className="r">EXP</th>
            <th className="r hide-sm">Clears</th>
            <th className="r hide-sm">FCs</th>
            <th className="r hide-sm"><GradeLetter grade="SSS" size="sm" /></th>
            <th className="r hide-sm"><GradeLetter grade="SS" size="sm" /></th>
            <th className="r hide-sm"><GradeLetter grade="S" size="sm" /></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const t = tallies.get(r.userId) ?? NO_TALLY;
            const tier = tierByOrder(r.tierOrder);
            const next = tierByOrder(tier ? tier.order + 1 : 1);
            return (
              <tr
                key={r.userId}
                data-banner={cleanLook(r.look).banner ? true : undefined}
                data-me={r.userId === me || undefined}
                data-top={r.rank <= 3 ? r.rank : undefined}
                style={{ "--tier": tier ? tier.color : "#777" } as CSSProperties}
              >
                <td className="b-rank">
                  <RowBanner look={r.look} uid={"lbp" + r.userId} />
                  #{fmt(r.rank)}
                </td>
                <td>
                  <Link className="b-player" href={"/u/" + r.osuUserId}>
                    <Avatar url={r.avatarUrl} />
                    <Flag code={r.countryCode} />
                    <PlayerName name={r.username} look={r.look} />
                  </Link>
                </td>
                <td>
                  <span
                    className="b-level"
                    style={{ "--fill": tier ? tierFill(tier) : "#777" } as CSSProperties}
                    title={next ? progressText(r.progress) + " to " + next.name : "Top pack"}
                  >
                    <RankIcon tier={tier} size={26} />
                    <span className="b-level-name">{tier ? tier.name : "Unranked"}</span>
                    <span className="b-bar">
                      <i style={{ width: (next ? r.progress ?? 0 : 100) + "%" }} />
                    </span>
                    <span className="b-pct">{next ? (r.progress ?? 0) + "%" : "Top"}</span>
                  </span>
                </td>
                <td className="r b-exp">{fmt(r.exp)}</td>
                <Stat n={t.clears} />
                <Stat n={t.fcs} />
                <Stat n={t.sss} />
                <Stat n={t.ss} />
                <Stat n={t.s} />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Plays ranked by EXP: who set each, on which map, and how it went. */
function ScoreTable({ rows, me }: { rows: TopPlay[]; me: number | null }) {
  return (
    <div className="table-wrap lb-wrap">
      <table className="board lb">
        <thead>
          <tr>
            <th className="b-rank">#</th>
            <th>Play</th>
            <th>Grade</th>
            <th className="r hide-sm">Accuracy</th>
            <th className="r hide-sm">Misses</th>
            <th className="r">EXP</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const tier = tierByOrder(r.tierOrder);
            return (
              <tr
                key={r.scoreId}
                data-banner={cleanLook(r.look).banner ? true : undefined}
                data-me={r.userId === me || undefined}
                data-top={r.rank <= 3 ? r.rank : undefined}
                style={{ "--tier": tier ? tier.color : "#777" } as CSSProperties}
              >
                <td className="b-rank">
                  <RowBanner look={r.look} uid={"lbs" + r.scoreId} />
                  #{fmt(r.rank)}
                </td>
                <td>
                  <div className="b-play">
                    <Avatar url={r.avatarUrl} />
                    <div className="b-play-text">
                      <Link className="b-play-who" href={"/u/" + r.osuUserId}>
                        <Flag code={r.countryCode} />
                        <PlayerName name={r.username} look={r.look} />
                      </Link>
                      <Link className="b-play-map" href={mapHref(r.osuBeatmapId, r.mod)}>
                        <RankIcon tier={tier} title={tier?.name} />
                        <span>
                          {r.title}
                          {r.version ? " [" + r.version + "]" : ""}
                        </span>
                        {r.mod !== "NM" ? <b>+{r.mod}</b> : null}
                      </Link>
                    </div>
                  </div>
                </td>
                <td><GradeLetter grade={r.grade} size="sm" /></td>
                <td className="r hide-sm">{r.accuracy != null ? r.accuracy.toFixed(2) + "%" : "·"}</td>
                <td className="r hide-sm">{fmt(r.missCount)}</td>
                <td className="r b-exp">{fmt(r.exp)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
