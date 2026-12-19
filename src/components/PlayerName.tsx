import type { CSSProperties } from "react";
import { cleanLook, type Look } from "@/lib/cosmetics";
import { FLAIR } from "@/lib/banners";
import "./cosmetics.css";

/** A leaderboard icon. */
export function Flair({ id, className = "pn-flair" }: { id: string; className?: string }) {
  const paths = FLAIR[id];
  if (!paths) return null;
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: paths }} />;
}

/** A player's name in the style, font and icon they have on. */
export function PlayerName({
  name,
  look,
  flair = true,
  className = "",
}: {
  name: string;
  look?: Look | unknown;
  flair?: boolean;
  className?: string;
}) {
  const l = cleanLook(look);
  const cls = ["pn", l.name, l.font, className].filter(Boolean).join(" ");
  const style = { "--c1": l.c1 ?? "#d2d2d2", "--c2": l.c2 ?? l.c1 ?? "#d2d2d2" } as CSSProperties;
  const text = <span className={cls} style={style}>{name}</span>;
  if (!flair || !l.flair) return text;
  return (
    <span className="pn-wrap">
      <Flair id={l.flair} />
      {text}
    </span>
  );
}
