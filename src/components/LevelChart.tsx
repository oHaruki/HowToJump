"use client";

import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { levelValue } from "@/lib/levels";
import type { LevelDay } from "@/lib/history";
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

const dateText = (day: string) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const levelName = (d: LevelDay) =>
  (tierByOrder(d.tierOrder)?.name ?? "Unranked") + (d.progress != null ? " " + d.progress + "%" : "");

/** A main level day by day as a line over the packs, with the day under the pointer read out. */
export function LevelChart({ days }: { days: LevelDay[] }) {
  const [range, setRange] = useState(90);
  const [at, setAt] = useState<number | null>(null);
  const shown = range === Infinity ? days : days.slice(-range);
  const values = shown.map(levelValue);
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  // At least a third of a pack tall, so a small move doesn't fill the chart.
  const pad = Math.max((hi - lo) * 0.15, (0.34 - (hi - lo)) / 2, 0.02);
  const [from, to] = [Math.max(0, lo - pad), Math.min(TIERS.length + 0.1, hi + pad)];
  const x = (i: number) => (shown.length < 2 ? 0 : (i / (shown.length - 1)) * W);
  const y = (v: number) => H - ((v - from) / (to - from)) * H;

  const line = values.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join("");
  const packs = TIERS.filter((t) => t.order >= from && t.order <= to);
  const last = shown[shown.length - 1];
  const colour = tierByOrder(last.tierOrder)?.color ?? "#777";
  const i = at == null ? null : Math.min(at, shown.length - 1);
  const read = i == null ? last : shown[i];

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const share = (e.clientX - box.left) / box.width;
    setAt(Math.max(0, Math.min(shown.length - 1, Math.round(share * (shown.length - 1)))));
  };
  const key = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    setAt((v) => Math.max(0, Math.min(shown.length - 1, (v ?? shown.length - 1) + step)));
  };

  return (
    <div className="box lc" style={{ "--tier": colour } as CSSProperties}>
      <div className="lc-head">
        <p className="lc-read" aria-live="polite">
          <RankIcon tier={tierByOrder(read.tierOrder)} size={30} />
          <b>{levelName(read)}</b>
          <span className="num">{read.exp.toLocaleString("en")} EXP</span>
          <span className="small">{dateText(read.day)}</span>
        </p>
        <div className="view-switch" role="group" aria-label="Time shown">
          {RANGES.map((r) => (
            <button key={r.label} type="button" aria-pressed={range === r.days} onClick={() => { setRange(r.days); setAt(null); }}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <div
        className="lc-plot"
        role="img"
        tabIndex={0}
        aria-label={"Main level from " + levelName(shown[0]) + " on " + dateText(shown[0].day) + " to " + levelName(last) + " on " + dateText(last.day)}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setAt(null)}
        onKeyDown={key}
        onBlur={() => setAt(null)}
      >
        {packs.map((t) => (
          <span key={t.slug} className="lc-pack" style={{ top: (y(t.order) / H) * 100 + "%" }}>
            {t.name}
          </span>
        ))}
        <svg viewBox={"0 0 " + W + " " + H} preserveAspectRatio="none" aria-hidden="true">
          <path className="lc-fill" d={line + "L" + W + " " + H + "L0 " + H + "Z"} />
          <path className="lc-line" d={line} />
        </svg>
        {i != null ? <span className="lc-cross" style={{ left: (x(i) / W) * 100 + "%" }} /> : null}
        <span
          className="lc-dot"
          style={{
            left: (x(i ?? shown.length - 1) / W) * 100 + "%",
            top: (y(values[i ?? shown.length - 1]) / H) * 100 + "%",
          }}
        />
      </div>
      <div className="lc-axis small">
        <span>{dateText(shown[0].day)}</span>
        <span>{dateText(last.day)}</span>
      </div>
    </div>
  );
}
