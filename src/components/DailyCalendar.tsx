"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { clearDailyMap, searchDailyEntries, setDailyMap } from "@/lib/actions";
import type { BankRow, DailyDay } from "@/lib/queries";
import { tierByOrder } from "@/lib/tiers";
import { RankIcon } from "@/components/RankIcon";
import { ModIcons, mapHref } from "@/components/ui";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const cover = (m: BankRow) =>
  m.osuBeatmapsetId ? "https://assets.ppy.sh/beatmaps/" + m.osuBeatmapsetId + "/covers/card.jpg" : null;

const longDay = (day: string) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("en", {
    weekday: "long", month: "long", day: "numeric", timeZone: "UTC",
  });

const monthName = (month: string) =>
  new Date(month + "-01T00:00:00Z").toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });

/** A month of days, each with its map; picking one opens it on the side to change. */
export function DailyCalendar({
  days,
  month,
  today,
  prev,
  next,
}: {
  days: DailyDay[];
  month: string;
  today: string;
  prev: string;
  next: string;
}) {
  const inMonth = days.filter((d) => d.day.startsWith(month));
  const [picked, setPicked] = useState(
    days.some((d) => d.day === today) ? today : inMonth.find((d) => d.day >= today)?.day ?? inMonth[0]?.day,
  );
  const day = days.find((d) => d.day === picked) ?? null;

  return (
    <div className="dcal">
      <div className="box dcal-month">
        <div className="dcal-bar">
          <Link className="btn btn-sm" href={"/staff/daily?m=" + prev} aria-label="Previous month">
            ←
          </Link>
          <b>{monthName(month)}</b>
          <Link className="btn btn-sm" href={"/staff/daily?m=" + next} aria-label="Next month">
            →
          </Link>
          {month !== today.slice(0, 7) ? (
            <Link className="btn btn-sm btn-ghost" href="/staff/daily">
              Today
            </Link>
          ) : null}
          <span className="dcal-key small">
            <i data-kind="manual" /> Set by hand <i data-kind="auto" /> Daily pick
          </span>
        </div>
        <div className="dcal-grid">
          {WEEK.map((w) => (
            <span key={w} className="dcal-wd lbl">
              {w}
            </span>
          ))}
          {days.map((d) => {
            const tier = d.map ? tierByOrder(d.map.tierOrder) : null;
            const art = d.map ? cover(d.map) : null;
            return (
              <button
                key={d.day}
                type="button"
                className="dcal-day"
                data-out={!d.day.startsWith(month) || undefined}
                data-past={d.day < today || undefined}
                data-today={d.day === today || undefined}
                data-picked={d.day === picked || undefined}
                data-kind={d.map ? (d.manual ? "manual" : "auto") : undefined}
                onClick={() => setPicked(d.day)}
              >
                {art ? <span className="dcal-art" style={{ backgroundImage: "url(" + art + ")" }} /> : null}
                <span className="dcal-num">{Number(d.day.slice(8))}</span>
                {d.map ? (
                  <span className="dcal-map">
                    <RankIcon tier={tier} size={22} title={tier?.name} />
                    <span>{d.map.title}</span>
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
      {day ? <DayPanel key={day.day} day={day} today={today} /> : null}
    </div>
  );
}

/** One day: its map, and for today on, a search to set another. */
function DayPanel({ day, today }: { day: DailyDay; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<BankRow[] | null>(null);
  const editable = day.day >= today;
  const m = day.map;
  const tier = m ? tierByOrder(m.tierOrder) : null;

  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) {
      setFound(null);
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      const rows = await searchDailyEntries(text);
      if (live) setFound(rows);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  const run = (fn: () => Promise<{ error?: string }>) => {
    setError(null);
    start(async () => {
      try {
        const r = await fn();
        if (r.error) setError(r.error);
        else {
          setQ("");
          router.refresh();
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  };

  return (
    <aside className="box stack dcal-panel">
      <div>
        <span className="lbl">{day.day === today ? "Today" : day.day < today ? "Past day" : "Coming up"}</span>
        <h2 className="dcal-date">{longDay(day.day)}</h2>
      </div>

      {m ? (
        <div className="dcal-pick">
          {cover(m) ? <span className="dcal-art" style={{ backgroundImage: "url(" + cover(m) + ")" }} /> : null}
          <div className="dcal-pick-body">
            <RankIcon tier={tier} size={40} title={tier?.name} />
            <div>
              <Link href={mapHref(m.osuBeatmapId, m.mod)}>
                <b>{m.title}</b>
              </Link>
              <span className="small">
                {m.version ? "[" + m.version + "] " : ""}
                {m.stars?.toFixed(2)}★ · {tier?.name}
              </span>
            </div>
            {m.mod !== "NM" ? <ModIcons mod={m.mod} /> : null}
          </div>
        </div>
      ) : (
        <p className="small">No map was shown this day.</p>
      )}

      {m ? (
        <p className="small">
          {day.manual
            ? "Set by " + (day.byName ?? "an admin") + "."
            : day.planned
              ? "The daily pick, as the bank stands now. It can change if maps are added or removed before the day."
              : "Chosen by the daily pick."}
        </p>
      ) : null}

      {error ? (
        <div className="notice bad">
          <div>{error}</div>
        </div>
      ) : null}

      {editable ? (
        <>
          {day.manual ? (
            <button className="btn btn-sm" type="button" disabled={pending} onClick={() => run(() => clearDailyMap(day.day))}>
              Back to the daily pick
            </button>
          ) : null}
          <label className="field">
            <span className="lbl">Set another map</span>
            <input
              type="search"
              value={q}
              placeholder="Title, mapper, beatmap ID or osu! link"
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          {found ? (
            found.length ? (
              <ul className="dcal-found">
                {found.map((r) => {
                  const t = tierByOrder(r.tierOrder);
                  return (
                    <li key={r.entryId}>
                      <RankIcon tier={t} size={24} title={t?.name} />
                      <span>
                        <b>{r.title}</b>
                        <span className="small">
                          [{r.version}] · {r.stars?.toFixed(2)}★{r.mod !== "NM" ? " · " + r.mod : ""}
                        </span>
                      </span>
                      <button
                        className="btn btn-sm btn-primary"
                        type="button"
                        disabled={pending || r.entryId === m?.entryId}
                        onClick={() => run(() => setDailyMap(day.day, r.entryId))}
                      >
                        {r.entryId === m?.entryId ? "Shown" : "Set"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="small">No ladder map matches that.</p>
            )
          ) : null}
        </>
      ) : null}
    </aside>
  );
}
