import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getComparison, type MapBest } from "@/lib/rival-queries";
import { missText, winExp, winGoal, winText } from "@/lib/rivals";
import { cleanLook } from "@/lib/cosmetics";
import { MAIN_LEVEL, levelValue } from "@/lib/levels";
import { snapshotOf } from "@/lib/progress";
import type { BankRow } from "@/lib/queries";
import { CATEGORIES, shortCategory, tierByOrder } from "@/lib/tiers";
import { Banner } from "@/components/Banner";
import { Cover } from "@/components/Cover";
import { DuelRadar } from "@/components/DuelRadar";
import { LiveRefresh } from "@/components/LiveRefresh";
import { ladderPosition } from "@/components/LevelView";
import { PlayTabs } from "@/components/PlayTabs";
import { PlayerName } from "@/components/PlayerName";
import { RankIcon } from "@/components/RankIcon";
import { RivalRows, RivalToggle } from "@/components/RivalControls";
import { GradeLetter, ModIcons, mapHref } from "@/components/ui";
import "../rivals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Compare" };

type Level = { tierOrder: number | null; progress: number | null };
type Player = { osuUserId: number; username: string; avatarUrl: string | null; look: unknown };

function Side({ player, level, right }: { player: Player; level: Level; right?: boolean }) {
  const look = cleanLook(player.look);
  const tier = tierByOrder(level.tierOrder);
  return (
    <div className="rv-side" data-right={right || undefined}>
      {look.banner && look.b1 && look.b2 && look.seed ? (
        <div className="rv-ban" aria-hidden="true">
          <Banner id={look.banner} c1={look.b1} c2={look.b2} seed={look.seed} uid={right ? "vsb" : "vsa"} still />
        </div>
      ) : null}
      {player.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="rv-av" src={player.avatarUrl} alt="" />
      ) : (
        <span className="rv-av" />
      )}
      <div className="rv-id">
        <Link href={"/u/" + player.osuUserId}>
          <PlayerName name={player.username} look={look} className="rv-name" />
        </Link>
        <span className="rv-lv">
          <RankIcon tier={tier} size={24} />
          {tier?.name ?? "Unranked"}
          {level.progress != null ? " " + level.progress + "%" : ""}
        </span>
      </div>
    </div>
  );
}

function Result({ who, best, them }: { who: string; best: MapBest | null; them?: boolean }) {
  return (
    <span className="rv-res" data-them={them || undefined}>
      <small>{who}</small>
      {best ? <span><GradeLetter grade={best.grade} size="sm" /> {missText(best.missCount)}</span> : <span>Not played</span>}
    </span>
  );
}

function MapRow({ map, mine, theirs, name, goal }: {
  map: BankRow;
  mine: MapBest | null;
  theirs: MapBest;
  name: string;
  /** Shows what beats the other player's result. */
  goal: boolean;
}) {
  const tier = tierByOrder(map.tierOrder);
  const win = goal ? winGoal(theirs, mine) : null;
  const exp = goal ? Math.round(winExp(win, theirs, mine)) : 0;
  return (
    <Link className="rv-row" data-goal={goal || undefined} href={mapHref(map.osuBeatmapId, map.mod)}>
      <Cover setId={map.osuBeatmapsetId} tierOrder={map.tierOrder} className="rv-thumb" label={false} />
      <span className="rv-map">
        <b><span>{map.title}</span>{map.mod !== "NM" ? <ModIcons mod={map.mod} /> : null}</b>
        <span><RankIcon tier={tier} size={18} /><span>{tier?.name}{map.version ? " · [" + map.version + "]" : ""}</span></span>
      </span>
      <Result who="You" best={mine} />
      <Result who={name} best={theirs} them />
      {goal ? (
        <span className="rv-goal">
          <b>{winText(win)}</b>
          {win ? <small>wins it{exp > 0 ? ", map EXP +" + exp.toLocaleString("en") : ""}</small> : null}
        </span>
      ) : null}
    </Link>
  );
}

/** The signed in player against anyone on the site. */
export default async function ComparePage({ params }: { params: Promise<{ osuUserId: string }> }) {
  const session = await auth();
  if (!session?.userId) redirect("/");
  const duel = await getComparison(session.userId, Number((await params).osuUserId));
  if (!duel) notFound();
  const { me, them, ahead, behind, only, maps, isRival } = duel;
  if (me.userId === them.userId) redirect("/rivals");

  const mine = snapshotOf(duel.myLevels), theirs = snapshotOf(duel.theirLevels);
  const skills = CATEGORIES.map((c) => ({
    label: shortCategory(c), a: levelValue(mine[c]), b: levelValue(theirs[c]),
  }));
  const name = them.username;

  // Closest first: the fewest misses to lose, then the easier map.
  const gap = (p: { mine: MapBest; theirs: MapBest }) => p.mine.missCount - p.theirs.missCount;
  const lost = [...behind].sort((x, y) => gap(x) - gap(y) || x.theirs.tierOrder - y.theirs.tierOrder);
  const held = [...ahead].sort((x, y) => gap(y) - gap(x) || y.theirs.tierOrder - x.theirs.tierOrder);
  const open = [...only].sort((x, y) => x.tierOrder - y.tierOrder || y.missCount - x.missCount);

  const rows = (list: Array<{ mine: MapBest | null; theirs: MapBest }>, goal: boolean, empty: string) => {
    const nodes = list.flatMap((p) => {
      const map = maps.get(p.theirs.entryId);
      return map ? [<MapRow key={map.entryId} map={map} {...p} name={name} goal={goal} />] : [];
    });
    return nodes.length ? <RivalRows rows={nodes} /> : <p className="small">{empty}</p>;
  };

  return (
    <div className="view rv rv-cmp">
      <LiveRefresh />
      <div className="rv-bar">
        <Link className="small" href="/rivals">← All rivals</Link>
        <RivalToggle osuUserId={them.osuUserId} on={isRival} />
      </div>
      <h1 className="sr-only">You and {name}</h1>
      <div className="rv-vs">
        <Side player={me} level={mine[MAIN_LEVEL]} />
        <div className="rv-score">
          <b><span>{ahead.length}</span><i>:</i><span>{behind.length}</span></b>
          <small>maps led, of {ahead.length + behind.length} you both played</small>
        </div>
        <Side player={them} level={theirs[MAIN_LEVEL]} right />
      </div>

      <section className="rv-skill" aria-label="Skills">
        <DuelRadar skills={skills} />
        <div>
          {skills.map((s) => {
            const a = ladderPosition(s.a), b = ladderPosition(s.b);
            return (
              <div className="rv-cat" key={s.label}>
                <span data-win={s.a > s.b || undefined}>
                  <RankIcon tier={a.tier} size={24} /><b>{a.tier?.name ?? "Unranked"}</b> {Math.round(a.into)}%
                </span>
                <span>{s.label}</span>
                <span data-win={s.b > s.a || undefined}>
                  {Math.round(b.into)}% <b>{b.tier?.name ?? "Unranked"}</b><RankIcon tier={b.tier} size={24} />
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rv-sec">
        <PlayTabs
          tabs={[
            {
              label: name + " leads " + behind.length,
              note: "The closest maps first, with the result that wins each one.",
              content: rows(lost, true, name + " leads no map you both played."),
            },
            {
              label: "You lead " + ahead.length,
              note: "The closest maps first. These are the ones " + name + " could take.",
              content: rows(held, false, "You lead no map you both played yet."),
            },
            {
              label: "Only " + name + " " + only.length,
              note: "Maps " + name + " has passed and you haven't, easiest pack first.",
              content: rows(open.map((t) => ({ mine: null, theirs: t })), true, "You have passed every map " + name + " has."),
            },
          ]}
        />
      </section>
    </div>
  );
}
