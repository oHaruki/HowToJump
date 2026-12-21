import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { countNewPasses, getRivalsPage } from "@/lib/rival-queries";
import { MAX_RIVALS, winGoal, type WinGoal } from "@/lib/rivals";
import { cleanLook } from "@/lib/cosmetics";
import { progressText } from "@/lib/levels";
import { tierByOrder, tierFill, tierText } from "@/lib/tiers";
import { timeAgo } from "@/lib/time";
import { Banner } from "@/components/Banner";
import { Cover } from "@/components/Cover";
import { LiveRefresh } from "@/components/LiveRefresh";
import { PlayerName } from "@/components/PlayerName";
import { RankIcon } from "@/components/RankIcon";
import { RivalAdd, RivalsSeen } from "@/components/RivalControls";
import { Flag, ModIcons, SectionHead, mapHref } from "@/components/ui";
import "../leaderboard/leaderboard.css";
import "./rivals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Rivals" };

const fmt = (n: number) => Math.round(n).toLocaleString("en");

/** What wins a map back, as a sentence. */
function winBackText(goal: WinGoal | null): string {
  if (!goal) return "Can't be beaten.";
  if (goal.kind === "misses") {
    return "Get " + goal.misses + (goal.misses === 1 ? " miss" : " misses") + (goal.misses ? " or fewer" : "") + " to win it back.";
  }
  if (goal.kind === "accuracy") return "Same misses with over " + goal.over.toFixed(2) + "% wins it back.";
  return "Full combo it" + (goal.over != null ? " with over " + goal.over.toFixed(2) + "%" : "") + " to win it back.";
}

/** The players someone picked to beat, and the maps those players took off them. */
export default async function RivalsPage() {
  const session = await auth();
  if (!session?.userId) redirect("/");
  const me = session.userId;
  const renderedAt = new Date().toISOString();
  const [{ standings, winBack, lost }, news] = await Promise.all([getRivalsPage(me), countNewPasses(me)]);
  const count = standings.length - 1;

  return (
    <div className="view rv">
      <LiveRefresh />
      <RivalsSeen renderedAt={renderedAt} news={news} />
      <div className="rv-top">
        <SectionHead title="Rivals">
          Pick up to {MAX_RIVALS} players you want to beat. You see when they pass you on a map, and
          what it takes to win it back.
        </SectionHead>
        <RivalAdd full={count >= MAX_RIVALS} />
      </div>

      {count > 0 ? (
        <>
          <section className="rv-sec">
            <h2>Maps to win back</h2>
            {winBack.length ? (
              <div className="rv-cards">
                {winBack.map(({ map, rival, mine, theirs, pass }) => {
                  const tier = tierByOrder(map.tierOrder);
                  return (
                    <Link className="rv-card" key={map.entryId} href={mapHref(map.osuBeatmapId, map.mod)}>
                      <Cover setId={map.osuBeatmapsetId} kind="card" tierOrder={map.tierOrder} className="rv-img" label={false} />
                      <span className="rv-card-in">
                        <span className="rv-who">
                          {rival.avatarUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={rival.avatarUrl} alt="" loading="lazy" />
                          ) : null}
                          <span>{rival.username} passed you {timeAgo(pass.at)}</span>
                        </span>
                        <b className="rv-title">{map.title}</b>
                        <span className="rv-sub" style={{ color: tierText(tier) }}>
                          <RankIcon tier={tier} size={20} />
                          {tier?.name}
                          {map.mod !== "NM" ? <ModIcons mod={map.mod} /> : null}
                        </span>
                        <span className="rv-duel">
                          <span>Your misses<b>{fmt(mine.missCount)}</b></span>
                          <span>Theirs<b>{fmt(theirs.missCount)}</b></span>
                        </span>
                        <span className="rv-goal-line">{winBackText(winGoal(theirs, mine))}</span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <p className="small">Nothing to win back right now. Plays show up here about a minute after they are set.</p>
            )}
            {lost > winBack.length ? (
              <p className="small">The newest {winBack.length} of {lost}. Compare with a rival to see every map they lead.</p>
            ) : null}
          </section>

          <section className="rv-sec">
            <h2>Standings</h2>
            <div className="table-wrap lb-wrap">
              <table className="board lb">
                <thead>
                  <tr>
                    <th className="b-rank">#</th>
                    <th>Player</th>
                    <th>Level</th>
                    <th className="r hide-sm">EXP</th>
                    <th>You lead, they lead</th>
                    <th className="hide-sm"><span className="sr-only">Compare</span></th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((p, i) => {
                    const own = p.userId === me;
                    const tier = tierByOrder(p.tierOrder);
                    const next = tierByOrder(tier ? tier.order + 1 : 1);
                    const look = cleanLook(p.look);
                    const banner = !own && look.banner && look.b1 && look.b2 && look.seed ? look : null;
                    return (
                      <tr
                        key={p.userId}
                        data-me={own || undefined}
                        data-banner={banner ? true : undefined}
                        style={{ "--tier": tier ? tier.color : "#777" } as CSSProperties}
                      >
                        <td className="b-rank">
                          {banner ? (
                            <span className="lb-ban" aria-hidden="true">
                              <Banner id={banner.banner!} c1={banner.b1!} c2={banner.b2!} seed={banner.seed!} uid={"rv" + p.userId} still />
                            </span>
                          ) : null}
                          #{i + 1}
                        </td>
                        <td>
                          <Link className="b-player" href={own ? "/me" : "/rivals/" + p.osuUserId}>
                            {p.avatarUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img className="av" src={p.avatarUrl} alt="" loading="lazy" />
                            ) : (
                              <span className="av" />
                            )}
                            <Flag code={p.countryCode} />
                            <PlayerName name={p.username} look={look} />
                          </Link>
                        </td>
                        <td>
                          <span className="b-level" style={{ "--fill": tier ? tierFill(tier) : "#777" } as CSSProperties} title={next ? progressText(p.progress) + " to " + next.name : "Top pack"}>
                            <RankIcon tier={tier} size={26} />
                            <span className="b-level-name">{tier ? tier.name : "Unranked"}</span>
                            <span className="b-bar"><i style={{ width: (next ? p.progress ?? 0 : 100) + "%" }} /></span>
                            <span className="b-pct">{next ? (p.progress ?? 0) + "%" : "Top"}</span>
                          </span>
                        </td>
                        <td className="r b-exp hide-sm">{fmt(p.exp)}</td>
                        <td>
                          {own ? (
                            <span className="small">You</span>
                          ) : p.ahead + p.behind ? (
                            <span className="rv-split">
                              <b>{p.ahead}</b>
                              <span aria-hidden="true"><i style={{ flex: p.ahead }} /><i style={{ flex: p.behind }} /></span>
                              <b>{p.behind}</b>
                            </span>
                          ) : (
                            <span className="small">No shared maps</span>
                          )}
                        </td>
                        <td className="r hide-sm">
                          {own ? null : <Link className="btn btn-sm" href={"/rivals/" + p.osuUserId}>Compare</Link>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <p>
          You have no rivals yet. Add someone by name, or open a player from the{" "}
          <Link href="/leaderboard">leaderboard</Link> and press Compare with me.
        </p>
      )}
    </div>
  );
}
