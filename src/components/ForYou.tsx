"use client";

import { useState, useTransition } from "react";
import { shuffleGains, shuffleRecommendations } from "@/lib/actions";
import type { GainPick, Recommendations } from "@/lib/queries";
import { goalText } from "@/lib/gains";
import { shortCategory, tierByOrder } from "@/lib/tiers";
import { MapTile } from "@/components/MapTile";
import "./foryou.css";

/** What the target star rating comes from, in a line. */
function basisLine({ target }: Recommendations) {
  const stars = target.stars.toFixed(2) + "★";
  if (target.basis === "plays") return "Around " + stars + ", a little above your best clean plays.";
  if (target.basis === "rank") return "Around " + stars + ", guessed from your osu! rank until you play a few maps.";
  return "Starting maps, until you play a few.";
}

/** The result to go for and what it does to the player's level. */
function GainNote({ gain: g }: { gain: GainPick["gain"] }) {
  const name = shortCategory(g.category);
  const pack = g.after.tierOrder !== g.before.tierOrder ? tierByOrder(g.after.tierOrder) : null;
  const main = tierByOrder(g.mainPack);
  return (
    <span className="gain">
      <span className="gain-goal">{goalText(g.goal)}</span>
      <span className="gain-exp">
        <b>+{Math.round(g.exp).toLocaleString("en")}</b> {name} EXP
      </span>
      <span className="gain-to">
        {main
          ? "Gets your main level to " + main.name
          : pack
            ? "Gets " + name + " to " + pack.name
            : g.after.progress == null
              ? "Top pack already"
              : g.after.progress === g.before.progress
                ? (tierByOrder(g.after.tierOrder)?.name ?? "Unranked") + " " + g.after.progress + "%"
                : (tierByOrder(g.after.tierOrder)?.name ?? "Unranked") + " " + g.before.progress + "% to " + g.after.progress + "%"}
      </span>
    </span>
  );
}

/**
 * Maps for the signed in player under two tabs: the ones that would raise
 * their level most, and unplayed ones near their star rating. Each has a
 * button for another set.
 */
export function ForYou({
  initial,
  gains: firstGains,
  className,
}: {
  initial: Recommendations;
  gains: GainPick[];
  className?: string;
}) {
  const [tab, setTab] = useState<"level" | "new">(firstGains.length ? "level" : "new");
  const [recs, setRecs] = useState(initial);
  const [gains, setGains] = useState(firstGains);
  const [seed, setSeed] = useState(0);
  const [turn, setTurn] = useState(0);
  const [pending, start] = useTransition();

  const shuffle = () =>
    start(async () => {
      if (tab === "level") {
        const next = await shuffleGains(turn + 1);
        setTurn(turn + 1);
        if (next?.length) setGains(next);
        return;
      }
      const r = await shuffleRecommendations(seed + 1);
      setSeed(seed + 1);
      if (r) setRecs(r);
    });

  const level = tab === "level";
  return (
    <section className={"for-you" + (className ? " " + className : "")} aria-label="Maps for you">
      <div className="for-you-head">
        <div>
          <h2>Maps for you</h2>
          <p className="for-you-line">
            {level ? "The maps that would raise your level most, and the result to go for on each." : basisLine(recs)}
          </p>
        </div>
        <div className="for-you-tools">
          {firstGains.length ? (
            <div className="view-switch" role="group" aria-label="Which maps">
              <button type="button" aria-pressed={level} onClick={() => setTab("level")}>
                Raise my level
              </button>
              <button type="button" aria-pressed={!level} onClick={() => setTab("new")}>
                New maps
              </button>
            </div>
          ) : null}
          <button className="btn btn-sm for-you-shuffle" type="button" onClick={shuffle} disabled={pending}>
            {pending ? "Picking" : level ? "Show others" : "Shuffle"}
          </button>
        </div>
      </div>
      {level ? (
        <div className="tile-grid for-you-grid" data-pending={pending || undefined}>
          {gains.map(({ map, gain }) => (
            <MapTile key={map.entryId} map={map} note={<GainNote gain={gain} />} />
          ))}
        </div>
      ) : recs.maps.length ? (
        <div className="tile-grid for-you-grid" data-pending={pending || undefined}>
          {recs.maps.map((m) => (
            <MapTile key={m.entryId} map={m} />
          ))}
        </div>
      ) : (
        <p>You have played every map near your level. Try a harder pack.</p>
      )}
    </section>
  );
}
