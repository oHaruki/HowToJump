"use client";

import { useState, useTransition } from "react";
import { shuffleRecommendations } from "@/lib/actions";
import type { Recommendations } from "@/lib/queries";
import { MapTile } from "@/components/MapTile";

/** What the target star rating comes from, in a line. */
function basisLine({ target }: Recommendations) {
  const stars = target.stars.toFixed(2) + "★";
  if (target.basis === "plays") return "Around " + stars + ", a little above your best clean plays.";
  if (target.basis === "rank") return "Around " + stars + ", guessed from your osu! rank until you play a few maps.";
  return "Starting maps, until you play a few.";
}

/** Map picks for the signed in player, with a button for another set. */
export function ForYou({ initial, className }: { initial: Recommendations; className?: string }) {
  const [recs, setRecs] = useState(initial);
  const [seed, setSeed] = useState(0);
  const [pending, start] = useTransition();

  const shuffle = () =>
    start(async () => {
      const next = seed + 1;
      const r = await shuffleRecommendations(next);
      setSeed(next);
      if (r) setRecs(r);
    });

  return (
    <section className={"for-you" + (className ? " " + className : "")} aria-label="Maps for you">
      <div className="for-you-head">
        <div>
          <h2>Maps for you</h2>
          <p className="for-you-line">{basisLine(recs)}</p>
        </div>
        <button className="btn btn-sm for-you-shuffle" type="button" onClick={shuffle} disabled={pending}>
          {pending ? "Picking" : "Shuffle"}
        </button>
      </div>
      {recs.maps.length ? (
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
