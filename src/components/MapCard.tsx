import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { CopyBeatmapId } from "@/components/CopyBeatmapId";
import { RankIcon } from "@/components/RankIcon";
import { NONE } from "@/components/ui";
import { tierByOrder } from "@/lib/tiers";

/**
 * One card, used by every surface that shows a map: art behind, the pack
 * left, the map and its chips next, the figures right. The bank shows the
 * pack as a tile; staff screens put a control there and add actions or a
 * footer.
 */
export function MapCard({
  osuBeatmapId,
  osuBeatmapsetId,
  title,
  version,
  mapper,
  tierOrder,
  stars,
  bpm,
  drain,
  cs,
  ar,
  od,
  pack,
  tags,
  actions,
  leading,
  status,
  tone,
  packEditable,
  score,
  linkTitle = true,
  href,
  links,
  footer,
}: {
  osuBeatmapId: number;
  osuBeatmapsetId: number | null;
  title: string | null;
  version: string | null;
  mapper: string | null;
  tierOrder: number | null;
  stars: number | null;
  bpm: number | null;
  drain: string;
  cs: number | null;
  ar: number | null;
  od: number | null;
  /** Left slot: a pack tile on the bank, a control on staff screens. */
  pack?: ReactNode;
  tags?: ReactNode;
  actions?: ReactNode;
  leading?: ReactNode;
  status?: ReactNode;
  tone?: "error" | "attention" | "muted";
  /** Widens the pack slot when it holds a control rather than a tile. */
  packEditable?: boolean;
  /** A player's result on the map, right of the map and its figures. */
  score?: ReactNode;
  linkTitle?: boolean;
  /** The map's page on this site; the title links to osu! when there is none. */
  href?: string;
  /** Adds a line under the map: osu!direct, its osu! page and a button that copies its ID. */
  links?: boolean;
  /** A full width strip along the bottom of the card. */
  footer?: ReactNode;
}) {
  const url = osuBeatmapsetId
    ? "https://osu.ppy.sh/beatmapsets/" + osuBeatmapsetId + "#osu/" + osuBeatmapId
    : "https://osu.ppy.sh/b/" + osuBeatmapId;
  const sub = [version ? "[" + version + "]" : "", mapper]
    .filter(Boolean)
    .join("  " + NONE + "  ");

  return (
    <article className="mapcard" data-tone={tone ?? ""}>
      <CardArt setId={osuBeatmapsetId} tierOrder={tierOrder} />

      <div className={"mapcard-inner" + (score ? " scored" : "")}>
        {leading ? <div className="mapcard-lead">{leading}</div> : null}

        <div className="mapcard-left">
          {pack ? (
            <div className={"mapcard-pack" + (packEditable ? " editable" : "")}>
              {pack}
            </div>
          ) : null}

          <div className="mapcard-info">
            {linkTitle && href ? (
              <Link className="mapcard-title" href={href}>
                {title || "beatmap " + osuBeatmapId}
              </Link>
            ) : linkTitle ? (
              <a
                className="mapcard-title"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {title || "beatmap " + osuBeatmapId}
              </a>
            ) : (
              <span className="mapcard-title">{title || "beatmap " + osuBeatmapId}</span>
            )}
            <span className="mapcard-sub">{sub}</span>
            {links ? (
              <span className="mapcard-links">
                <a href={"osu://b/" + osuBeatmapId} title="Open in osu! with osu!direct">
                  <svg viewBox="0 0 16 16" aria-hidden>
                    <path d="M8 2.5v7.5M4.75 6.75 8 10l3.25-3.25M3 13.5h10" />
                  </svg>
                  osu!direct
                </a>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  osu! page ↗
                </a>
                <CopyBeatmapId id={osuBeatmapId} compact />
              </span>
            ) : null}
          </div>

          {tags ? <div className="mapcard-tags">{tags}</div> : null}
        </div>

        <div className="mapcard-stats">
          <span>
            <i>Stars</i>
            <b>{stars != null ? stars.toFixed(2) + "★" : NONE}</b>
          </span>
          <span>
            <i>BPM</i>
            <b>{bpm != null ? Math.round(bpm) : NONE}</b>
          </span>
          <span>
            <i>Length</i>
            <b>{drain || NONE}</b>
          </span>
          <span><i>CS</i><b>{cs ?? NONE}</b></span>
          <span><i>AR</i><b>{ar ?? NONE}</b></span>
          <span><i>OD</i><b>{od ?? NONE}</b></span>
        </div>

        {score ? <div className="mapcard-score">{score}</div> : null}
        {status ? <div className="mapcard-status">{status}</div> : null}
        {actions ? <div className="mapcard-actions">{actions}</div> : null}
      </div>

      {footer ? <div className="mapcard-foot">{footer}</div> : null}
    </article>
  );
}

/**
 * The art behind a card: a pack tinted gradient with the cover over it.
 * Sets with no cover 404, so the gradient is painted underneath rather than
 * swapped in, which needs no JavaScript and no hydration.
 */
function CardArt({
  setId,
  tierOrder,
}: {
  setId: number | null;
  tierOrder: number | null;
}) {
  const tier = tierByOrder(tierOrder);
  // Read by the layer and by the patch over a broken image, so one value
  // cannot drift from the other.
  const fill =
    "linear-gradient(120deg, color-mix(in srgb, " +
    (tier ? tier.color : "#777") +
    " 26%, var(--bg-d)), var(--bg-d))";

  return (
    <div className="mapcard-art" style={{ "--art-fill": fill } as CSSProperties}>
      {setId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={"https://assets.ppy.sh/beatmaps/" + setId + "/covers/cover.jpg"}
          alt=""
          loading="lazy"
          decoding="async"
        />
      ) : null}
    </div>
  );
}

/** The pack as it appears on read-only surfaces. */
export function PackTile({ tierOrder }: { tierOrder: number | null }) {
  const tier = tierByOrder(tierOrder);
  return (
    <div className="packtile">
      <RankIcon className="packtile-icon" tier={tier} size={60} />
      <span className="packtile-name">{tier ? tier.name : "unassigned"}</span>
    </div>
  );
}
