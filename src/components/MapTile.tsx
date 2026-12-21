import type { ReactNode } from "react";
import Link from "next/link";
import type { BankRow } from "@/lib/queries";
import { tierByOrder } from "@/lib/tiers";
import { Cover } from "@/components/Cover";
import { PackMark } from "@/components/RankIcon";
import { GradeLetter, ModIcons, mapHref } from "@/components/ui";

/** A map as a small tile: cover, name, numbers and pack, with a grade when played. */
export function MapTile({
  map: m,
  grade,
  misses,
  muted,
  note,
}: {
  map: BankRow;
  /** The viewer's grade on it. */
  grade?: string;
  misses?: number;
  /** Dims the cover, for maps not played yet. */
  muted?: boolean;
  /** A line or two under the numbers. */
  note?: ReactNode;
}) {
  return (
    <Link className="tile" href={mapHref(m.osuBeatmapId, m.mod)} data-muted={muted || undefined}>
      <span className="tile-art">
        <Cover setId={m.osuBeatmapsetId} kind="card" tierOrder={m.tierOrder} className="tile-img" label={false} />
      </span>
      {grade ? (
        <span className="tile-grade">
          <GradeLetter grade={grade} size="sm" />
          {misses != null ? <span>{misses === 1 ? "1 miss" : misses + " misses"}</span> : null}
        </span>
      ) : null}
      <span className="tile-body">
        <b>{m.title}</b>
        <span className="tile-sub">
          {[m.version ? "[" + m.version + "]" : "", m.mapper].filter(Boolean).join(" · ")}
        </span>
        <span className="tile-stats">
          <span>{m.stars?.toFixed(2)}★</span>
          {m.bpm != null ? <span>{Math.round(m.bpm)} bpm</span> : null}
          <span>{m.drain}</span>
          {m.mod !== "NM" ? <ModIcons mod={m.mod} /> : null}
        </span>
        {note}
        <PackMark tier={tierByOrder(m.tierOrder)} />
      </span>
    </Link>
  );
}
