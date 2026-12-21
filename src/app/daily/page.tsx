import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import {
  getDailyBoard, getDailyMap, getDailyResults, getPastDaily, type DailyResult, type DailyScore,
} from "@/lib/queries";
import { addDays, dayEnd, dayKey } from "@/lib/daily";
import { tierByOrder } from "@/lib/tiers";
import { Countdown } from "@/components/Countdown";
import { Cover } from "@/components/Cover";
import { LiveRefresh } from "@/components/LiveRefresh";
import { PlayerName } from "@/components/PlayerName";
import { RankIcon } from "@/components/RankIcon";
import { Flag, GradeLetter, ModIcons, SectionHead, mapHref } from "@/components/ui";
import "@/app/leaderboard/leaderboard.css";
import "./daily.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Map of the day",
  description: "One map a day, a new leaderboard every day.",
};

/** How many past days the list shows. */
const PAST_DAYS = 30;

/** Whether text is a real "YYYY-MM-DD" day. */
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && dayKey(new Date(s)) === s;

/** "21 December 2026", or without the year. */
const dayName = (day: string, year = true) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric", month: "long", year: year ? "numeric" : undefined, timeZone: "UTC",
  });

const missText = (n: number) => (n === 1 ? "1 miss" : n + " misses");

/** A day's map and its leaderboard, today's by default, over the days before. */
export default async function DailyPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const today = dayKey();
  const asked = (await searchParams).day;
  if (asked && (!isDay(asked) || asked > today)) notFound();
  const day = asked ?? today;

  const shown = day === today ? await getDailyMap(today) : await getPastDaily(day);
  if (!shown && asked) notFound();
  const [session, board, past, before, after] = await Promise.all([
    auth(),
    shown ? getDailyBoard(day, shown.map.entryId) : [],
    getDailyResults(today, PAST_DAYS),
    getPastDaily(addDays(day, -1)),
    day < today ? (day === addDays(today, -1) ? true : getPastDaily(addDays(day, 1))) : null,
  ]);
  const tier = tierByOrder(shown?.map.tierOrder);

  return (
    <div className="view">
      {day === today ? <LiveRefresh /> : null}
      <SectionHead title="Map of the day">
        A new map every day at midnight UTC. Only plays made that day count here, so
        an older score doesn&apos;t give anyone a head start.
      </SectionHead>

      {shown ? (
        <section className="stack-lg">
          <div className="dm-days">
            <h2>{day === today ? "Today" : dayName(day)}</h2>
            <nav className="row-tight" aria-label="Days">
              {before ? <Link className="btn btn-sm" href={"/daily?day=" + addDays(day, -1)}>Day before</Link> : null}
              {after ? (
                <Link className="btn btn-sm" href={addDays(day, 1) === today ? "/daily" : "/daily?day=" + addDays(day, 1)}>
                  Day after
                </Link>
              ) : null}
            </nav>
          </div>
          <Link
            className="dm-map"
            href={mapHref(shown.map.osuBeatmapId, shown.map.mod)}
            style={{ "--tier": tier?.color ?? "#777" } as CSSProperties}
          >
            <span className="dm-art">
              <Cover setId={shown.map.osuBeatmapsetId} kind="cover" tierOrder={shown.map.tierOrder} className="dm-cover" label={false} />
            </span>
            <RankIcon tier={tier} size={64} title={tier?.name} />
            <span className="dm-name">
              <b>{shown.map.title}</b>
              <span>
                {[shown.map.version ? "[" + shown.map.version + "]" : "", shown.map.mapper].filter(Boolean).join(" · ")}
              </span>
              <span className="dm-facts">
                <span>{shown.map.stars?.toFixed(2)}★</span>
                {shown.map.bpm != null ? <span>{Math.round(shown.map.bpm)} bpm</span> : null}
                <span>{shown.map.drain}</span>
                {shown.map.mod !== "NM" ? <ModIcons mod={shown.map.mod} /> : null}
              </span>
            </span>
            {day === today ? (
              <span className="dm-left">
                Ends in <Countdown end={dayEnd(day)} />
              </span>
            ) : null}
          </Link>
          {board.length ? (
            <DayBoard rows={board} me={session?.userId ?? null} />
          ) : (
            <p>{day === today ? "Nobody has passed it today yet. The top spot is open." : "Nobody passed it that day."}</p>
          )}
        </section>
      ) : (
        <p>The bank has no maps yet.</p>
      )}

      {past.length ? (
        <section className="stack-lg">
          <h2>Past days</h2>
          <PastDays rows={past} current={day} />
        </section>
      ) : null}
    </div>
  );
}

function DayBoard({ rows, me }: { rows: DailyScore[]; me: number | null }) {
  return (
    <div className="table-wrap lb-wrap">
      <table className="board lb">
        <thead>
          <tr>
            <th className="b-rank">#</th>
            <th>Player</th>
            <th>Grade</th>
            <th className="r">Misses</th>
            <th className="r hide-sm">Accuracy</th>
            <th className="r hide-sm">Set at (UTC)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.userId} data-me={r.userId === me || undefined} data-top={r.rank <= 3 ? r.rank : undefined}>
              <td className="b-rank">#{r.rank}</td>
              <td>
                <Link className="b-player" href={"/u/" + r.osuUserId}>
                  {r.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="av" src={r.avatarUrl} alt="" loading="lazy" />
                  ) : (
                    <span className="av" />
                  )}
                  <Flag code={r.countryCode} />
                  <PlayerName name={r.username} look={r.look} />
                </Link>
              </td>
              <td><GradeLetter grade={r.grade} size="sm" /></td>
              <td className="r b-exp">{r.missCount}</td>
              <td className="r hide-sm">{r.accuracy != null ? r.accuracy.toFixed(2) + "%" : "·"}</td>
              <td className="r hide-sm">{r.playedAt.toISOString().slice(11, 16)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PastDays({ rows, current }: { rows: DailyResult[]; current: string }) {
  return (
    <ol className="dm-past">
      {rows.map((r) => (
        <li key={r.day}>
          <Link href={"/daily?day=" + r.day} aria-current={r.day === current ? "page" : undefined}>
            <span className="dm-date">{dayName(r.day, false)}</span>
            <RankIcon tier={tierByOrder(r.map.tierOrder)} size={24} title={tierByOrder(r.map.tierOrder)?.name} />
            <b>{r.map.title}</b>
            <span className="dm-won">
              {r.winner ? (
                <>
                  <strong>{r.winner.username}</strong> won with {missText(r.winner.missCount)}
                </>
              ) : (
                "Nobody passed it"
              )}
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
