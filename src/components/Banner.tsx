"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { bannerSvg } from "@/lib/banners";
import "./cosmetics.css";

const CONFETTI = ["#ff4fa3", "#f0d959", "#4ef399", "#5fa6ff", "#ff6a3d"];

/** Particles for a banner effect. */
export function Particles({ kind, count = 14 }: { kind: string; count?: number }) {
  const base = kind === "spark" ? 2.5 : kind === "firefly" || kind === "meteor" ? 3 : 5;
  return (
    <div className="fx" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const r = ((i * 73) % 100) / 100, q = ((i * 37) % 100) / 100;
        return (
          <span
            key={i}
            className={kind}
            style={{
              left: r * 100 + "%",
              top: kind === "spark" || kind === "firefly" ? 8 + q * 80 + "%" : kind === "meteor" ? q * 60 + "%" : undefined,
              background: kind === "confetti" ? CONFETTI[i % CONFETTI.length] : undefined,
              animationDuration: (base + q * base).toFixed(1) + "s",
              animationDelay: "-" + (q * 8).toFixed(1) + "s",
            }}
          />
        );
      })}
    </div>
  );
}

/** A generated banner, with its effect on top. Fills the nearest positioned box. */
export function Banner({
  id,
  c1,
  c2,
  seed,
  effect,
  uid,
  count,
  still = false,
}: {
  id: string;
  c1: string;
  c2: string;
  seed: number;
  effect?: string | null;
  /** Keeps this banner's SVG ids apart from others on the page. */
  uid: string;
  count?: number;
  /** Drawn after load and kept still, for banners shown many times on a page. */
  still?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(!still);
  useEffect(() => setReady(true), []);
  const svg = useMemo(
    () => (ready ? bannerSvg(id, { c1, c2, seed }, uid, still) : ""),
    [ready, id, c1, c2, seed, uid, still],
  );

  // SMIL ignores the reduced motion setting, so it is paused here.
  useEffect(() => {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    ref.current?.querySelector("svg")?.pauseAnimations?.();
  }, [svg]);

  return (
    <>
      <div ref={ref} className={"gen-banner" + (still ? " gen-still" : "")} dangerouslySetInnerHTML={{ __html: svg }} />
      {effect ? <Particles kind={effect} count={count} /> : null}
    </>
  );
}
