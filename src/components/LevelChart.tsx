"use client";

import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { levelValue } from "@/lib/levels";
import { rankTicks, type LevelDay, type RankDay } from "@/lib/history";
import { TIERS, tierByOrder } from "@/lib/tiers";
import { RankIcon } from "@/components/RankIcon";
import "./history.css";

const W = 1000;
const H = 220;

const RANGES = [
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
  { label: "All", days: Infinity },
];

/** A level by name and its days, main first. */
export type LevelSeries = { label: string; days: LevelDay[] };

type View = "level" | "global" | "country";
type Place = { day: string; place: number };

const dateText = (day: string) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const levelName = (d: LevelDay) =>
  (tierByOrder(d.tierOrder)?.name ?? "Unranked") + (d.progress != null ? " " + d.progress + "%" : "");

const placeName = (p: Place) => "#" + p.place.toLocaleString("en");

/** The span a level line is drawn in and the packs inside it. */
function levelScale(values: number[]) {
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  // At least a third of a pack tall, so a small move doesn't fill the chart.
  const pad = Math.max((hi - lo) * 0.15, (0.34 - (hi - lo)) / 2, 0.02);
  const [from, to] = [Math.max(0, lo - pad), Math.min(TIERS.length + 0.1, hi + pad)];
  const lines = TIERS.filter((t) => t.order >= from && t.order <= to).map((t) => ({ at: t.order, label: t.name }));
  return { from, to, lines };
}

/** The same for places, held as negatives so first is on top. */
function placeScale(values: number[]) {
  const [best, worst] = [-Math.max(...values), -Math.min(...values)];
  // At least four places tall.
  const pad = Math.max((worst - best) * 0.15, (4 - (worst - best)) / 2);
  const [top, bottom] = [Math.max(0.5, best - pad), worst + pad];
  const lines = rankTicks(top, bottom).map((n) => ({ at: -n, label: "#" + n.toLocaleString("en") }));
  return { from: -bottom, to: -top, lines };
}

/** A player's levels and leaderboard places day by day, one at a time, with the day under the pointer read out. */
export function LevelChart({
  levels,
  ranks,
  country,
}: {
  levels: LevelSeries[];
  ranks: RankDay[];
  country: string | null;
}) {
  const [view, setView] = useState<View>("level");
  const [skill, setSkill] = useState(levels[0].label);
  const [range, setRange] = useState(90);
  const [at, setAt] = useState<number | null>(null);

  const cut = <T,>(days: T[]) => (range === Infinity ? days : days.slice(-range));
  const series = levels.find((l) => l.label === skill) ?? levels[0];
  const levelDays = cut(series.days);
  const places: Place[] = cut(
    ranks.flatMap((r) => {
      const place = view === "country" ? r.country : r.global;
      return place == null ? [] : [{ day: r.day, place }];
    }),
  );
  const ranked = view !== "level" && places.length > 0;

  const shown: Array<{ day: string }> = ranked ? places : levelDays;
  const values = ranked ? places.map((p) => -p.place) : levelDays.map(levelValue);
  const { from, to, lines } = ranked ? placeScale(values) : levelScale(values);
  const end = shown.length - 1;
  const x = (i: number) => (end ? (i / end) * W : W);
  const y = (v: number) => H - ((v - from) / (to - from)) * H;
  const line = end
    ? values.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join("")
    : "M0 " + y(values[0]).toFixed(1) + "L" + W + " " + y(values[0]).toFixed(1);

  const mainDays = levels[0].days;
  const colourOf = ranked ? mainDays[mainDays.length - 1] : levelDays[end];
  const colour = tierByOrder(colourOf.tierOrder)?.color ?? "#777";
  const i = at == null ? null : Math.min(at, end);
  const pick = i ?? end;
  const nameAt = (n: number) => (ranked ? placeName(places[n]) : levelName(levelDays[n]));
  const what = !ranked ? series.label + " level" : view === "country" ? country + " rank" : "Global rank";

  const views: Array<{ key: View; label: string }> = [
    { key: "level", label: "Level" },
    ...(ranks.length ? [{ key: "global" as const, label: "Global rank" }] : []),
    ...(country && ranks.some((r) => r.country != null)
      ? [{ key: "country" as const, label: "Country rank" }]
      : []),
  ];

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const share = (e.clientX - box.left) / box.width;
    setAt(Math.max(0, Math.min(end, Math.round(share * end))));
  };
  const key = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    setAt((v) => Math.max(0, Math.min(end, (v ?? end) + step)));
  };

  return (
    <div className="box lc" style={{ "--tier": colour } as CSSProperties}>
      <div className="lc-head">
        <div className="view-switch" role="group" aria-label="Graph shown">
          {views.map((v) => (
            <button key={v.key} type="button" aria-pressed={view === v.key} onClick={() => { setView(v.key); setAt(null); }}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="view-switch" role="group" aria-label="Time shown">
          {RANGES.map((r) => (
            <button key={r.label} type="button" aria-pressed={range === r.days} onClick={() => { setRange(r.days); setAt(null); }}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      {!ranked && levels.length > 1 ? (
        <div className="lc-skills" role="group" aria-label="Level shown">
          {levels.map((l) => (
            <button key={l.label} type="button" aria-pressed={l === series} onClick={() => { setSkill(l.label); setAt(null); }}>
              {l.label}
            </button>
          ))}
        </div>
      ) : null}
      <p className="lc-read" aria-live="polite">
        {ranked ? null : <RankIcon tier={tierByOrder(levelDays[pick].tierOrder)} size={30} />}
        <b>{nameAt(pick)}</b>
        {ranked ? (
          <span>{view === "country" ? "in " + country : "on the leaderboard"}</span>
        ) : (
          <span className="num">{levelDays[pick].exp.toLocaleString("en")} EXP</span>
        )}
        <span className="small">{dateText(shown[pick].day)}</span>
      </p>
      <div
        className="lc-plot"
        role="img"
        tabIndex={0}
        aria-label={what + " from " + nameAt(0) + " on " + dateText(shown[0].day) + " to " + nameAt(end) + " on " + dateText(shown[end].day)}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setAt(null)}
        onKeyDown={key}
        onBlur={() => setAt(null)}
      >
        {lines.map((l) => (
          <span key={l.at} className="lc-pack" style={{ top: (y(l.at) / H) * 100 + "%" }}>
            {l.label}
          </span>
        ))}
        <svg viewBox={"0 0 " + W + " " + H} preserveAspectRatio="none" aria-hidden="true">
          <path className="lc-fill" d={line + "L" + W + " " + H + "L0 " + H + "Z"} />
          <path className="lc-line" d={line} />
        </svg>
        {i != null ? <span className="lc-cross" style={{ left: (x(i) / W) * 100 + "%" }} /> : null}
        <span
          className="lc-dot"
          style={{ left: (x(pick) / W) * 100 + "%", top: (y(values[pick]) / H) * 100 + "%" }}
        />
      </div>
      <div className="lc-axis small">
        <span>{end ? dateText(shown[0].day) : ranked ? "Recorded daily from here on" : ""}</span>
        <span>{dateText(shown[end].day)}</span>
      </div>
    </div>
  );
}
