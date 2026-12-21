import type { CSSProperties } from "react";
import { tierText, type Tier } from "@/lib/tiers";

/** An icon's file: the 64px one up to 32px, the 200px one above. */
export function rankIconUrl(tier: Tier | null | undefined, size: number): string {
  return "/ranks/" + (tier?.slug ?? "unranked") + (size > 32 ? "" : "-64") + ".webp";
}

/**
 * A pack's icon, or the unranked one without a pack. Drawn as a background,
 * so a right click offers no image to save. `size` is in pixels; CSS can
 * override it.
 */
export function RankIcon({
  tier,
  size = 18,
  className,
  title,
}: {
  tier: Tier | null | undefined;
  size?: number;
  className?: string;
  /** Shown on hover and read out. Left off where the pack's name is beside it. */
  title?: string;
}) {
  return (
    <span
      className={"rank-icon" + (className ? " " + className : "")}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      title={title}
      data-empty={tier ? undefined : true}
      style={
        { "--size": size + "px", backgroundImage: "url(" + rankIconUrl(tier, size) + ")" } as CSSProperties
      }
    />
  );
}

/** A pack's icon with its name beside it. */
export function PackMark({ tier, size = 24 }: { tier: Tier | null | undefined; size?: number }) {
  return (
    <span className="pack-mark" style={{ color: tierText(tier) }}>
      <RankIcon tier={tier} size={size} />
      {tier?.name ?? "Unranked"}
    </span>
  );
}
