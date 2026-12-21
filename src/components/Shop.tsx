"use client";

import { useState, useTransition, type ReactNode } from "react";
import {
  EARNED_RULE, ITEMS, ONE_COLOUR, ROLL_PRICE, TWO_COLOUR, type Item, type Look, type PackColour, type Slot,
} from "@/lib/cosmetics";
import { buyItem, equipItem, rollBanner, setColours, takeOff } from "@/lib/shop-actions";
import { Banner, Particles } from "@/components/Banner";
import { Flair, PlayerName } from "@/components/PlayerName";
import "./shop.css";

type Unlocks = { goat: boolean; crown: boolean; packup: boolean; crowns: number };
type Line = { reason: string; amount: number; at: string };

const n = (v: number) => v.toLocaleString("en");

/** Sample colours for each banner's tile, so every tile shows at its best. */
const SAMPLE: Record<string, [string, string]> = {
  mesh: ["#8e44ad", "#5fa6ff"],
  lowpoly: ["#ffb84d", "#f19bc2"],
  glass: ["#d21f3c", "#ffb84d"],
  flow: ["#f19bc2", "#a2f0ff"],
  ribbons: ["#ffb84d", "#5fa6ff"],
  drift: ["#5fa6ff", "#4ef399"],
  current: ["#a2f0ff", "#8e44ad"],
  contours: ["#4ef399", "#5fa6ff"],
  aurora: ["#4ef399", "#8e44ad"],
  silk: ["#f19bc2", "#8e44ad"],
  trails: ["#ffb84d", "#5fa6ff"],
  hole: ["#ffb84d", "#d21f3c"],
  goat: ["#a2f0ff", "#f19bc2"],
};

const SECTIONS: Array<{ id: string; title: string; text: string; groups: Array<[string | null, (i: Item) => boolean]> }> = [
  {
    id: "names",
    title: "Name styles",
    text: "Your name on your profile and every board. Pick a colour and, separately, a font.",
    groups: [
      ["Colour", (i) => i.slot === "name"],
      ["Font", (i) => i.slot === "font"],
    ],
  },
  {
    id: "banners",
    title: "Banners",
    text: "Your profile's header. Each one is drawn from a pattern number, so no two players get the same one. Pick two pack colours, and draw a new pattern whenever you like.",
    groups: [
      ["Still", (i) => i.slot === "banner" && !i.moving],
      ["Moving", (i) => i.slot === "banner" && !!i.moving],
    ],
  },
  {
    id: "effects",
    title: "Banner effects",
    text: "A light layer of particles over your banner.",
    groups: [[null, (i) => i.slot === "effect"]],
  },
  {
    id: "icons",
    title: "Leaderboard icon",
    text: "One small icon beside your name on every board.",
    groups: [[null, (i) => i.slot === "flair"]],
  },
];

export function Shop({
  signedIn,
  balance,
  username,
  avatarUrl,
  look,
  owned,
  unlocks,
  colours,
  history,
  earn,
}: {
  signedIn: boolean;
  balance: number;
  username: string;
  avatarUrl: string | null;
  look: Look;
  owned: string[];
  unlocks: Unlocks;
  colours: PackColour[];
  history: Line[];
  earn: ReactNode;
}) {
  const [trying, setTrying] = useState<Partial<Record<Slot, string | null>>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const have = new Set(owned);

  const top = colours[colours.length - 1].hex;
  const second = (colours[colours.length - 2] ?? colours[colours.length - 1]).hex;
  const shown: Look = { c1: top, c2: second, b1: top, b2: second, seed: 7, ...look };
  for (const [slot, id] of Object.entries(trying)) {
    if (id === null) delete shown[slot as Slot];
    else if (id) shown[slot as Slot] = id;
  }

  const run = (act: () => Promise<{ error?: string }>, after?: () => void) =>
    start(async () => {
      setError(null);
      const r = await act();
      if (r.error) setError(r.error);
      else after?.();
    });

  const unlocked = (i: Item) => (i.earned ? unlocks[i.earned] : have.has(i.id));
  const worn = (i: Item) => look[i.slot] === i.id;

  const nameColours = look.name && (ONE_COLOUR.has(look.name) || look.name === TWO_COLOUR);
  const bannerColours = look.banner && look.banner !== "goat";

  return (
    <div className="shop">
      <div className="shop-top">
        <div className="box shop-preview">
          <div className="shop-ban">
            {shown.banner ? (
              <Banner
                id={shown.banner}
                c1={shown.b1!}
                c2={shown.b2!}
                seed={shown.seed!}
                effect={shown.effect}
                uid="pv"
              />
            ) : (
              <>
                <div className="gen-banner" />
                {shown.effect ? <Particles kind={shown.effect} /> : null}
              </>
            )}
            <div className="shop-id">
              {avatarUrl ? <img className="shop-av" src={avatarUrl} alt="" /> : <span className="shop-av" />}
              <PlayerName name={username} look={shown} className="shop-name" />
            </div>
          </div>
          <div className="shop-board" aria-label="On a board">
            <span className="shop-rank">#4</span>
            <PlayerName name={username} look={shown} />
            <span className="shop-exp">412,880</span>
          </div>

          {signedIn && (nameColours || bannerColours) ? (
            <div className="shop-pick">
              {nameColours ? (
                <ColourPair
                  label={look.name === TWO_COLOUR ? "Name colours" : "Name colour"}
                  colours={colours}
                  a={look.c1 ?? top}
                  b={look.c2 ?? second}
                  two={look.name === TWO_COLOUR}
                  disabled={pending}
                  onChange={(a, b) => run(() => setColours("name", a, b))}
                />
              ) : null}
              {bannerColours ? (
                <>
                  <ColourPair
                    label="Banner colours"
                    colours={colours}
                    a={look.b1 ?? top}
                    b={look.b2 ?? second}
                    two
                    disabled={pending}
                    onChange={(a, b) => run(() => setColours("banner", a, b))}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={pending || balance < ROLL_PRICE}
                    onClick={() => run(rollBanner)}
                  >
                    New pattern · {ROLL_PRICE} pts
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
          {Object.keys(trying).length ? (
            <p className="small shop-trying">
              Trying items on.{" "}
              <button type="button" className="linklike" onClick={() => setTrying({})}>
                Show what I wear
              </button>
            </p>
          ) : null}
          {error ? <p className="shop-error" role="alert">{error}</p> : null}
        </div>

        <div className="stack-lg">
          <div className="box shop-bal">
            {signedIn ? (
              <>
                <span className="lbl">Your points</span>
                <b className="shop-total">{n(balance)}</b>
                {history.length ? (
                  <ul className="shop-history">
                    {history.map((h, i) => (
                      <li key={i}>
                        <span>{h.reason}</span>
                        <span className={h.amount < 0 ? "spent" : "got"}>
                          {h.amount > 0 ? "+" : ""}
                          {n(h.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="small">Nothing yet. Play a bank map and sync, and your first points show up here.</p>
                )}
              </>
            ) : (
              <p className="small">Sign in with osu! to earn points and buy items. You can look around and try things on either way.</p>
            )}
          </div>
          {earn}
        </div>
      </div>

      {SECTIONS.map((s) => (
        <section key={s.id} className="stack shop-sec" id={s.id}>
          <h2>{s.title}</h2>
          <p className="small">{s.text}</p>
          {s.groups.map(([label, match]) => (
            <div key={label ?? s.id} className="stack">
              {label ? <span className="lbl">{label}</span> : null}
              <div className={"shop-grid" + (s.id === "banners" ? " wide" : "")}>
                {ITEMS.filter(match).map((item) => {
                  const on = shown[item.slot] === item.id;
                  return (
                    <div key={item.id} className={"shop-item" + (on ? " on" : "")}>
                      <button
                        type="button"
                        className="shop-sw"
                        aria-pressed={on}
                        aria-label={"Try on " + item.name}
                        onClick={() => setTrying((t) => ({ ...t, [item.slot]: on ? null : item.id }))}
                      >
                        <Swatch item={item} username={username} />
                      </button>
                      <div className="shop-meta">
                        <b>{item.name}</b>
                        {item.earned ? (
                          <span className="shop-earned">Earned</span>
                        ) : (
                          <span>{n(item.price)} pts</span>
                        )}
                      </div>
                      {item.earned ? (
                        <small>
                          {EARNED_RULE[item.earned]}
                          {item.earned === "crown" && signedIn && !unlocks.crown ? " (you hold " + unlocks.crowns + ")" : ""}
                        </small>
                      ) : item.note ? (
                        <small>{item.note}</small>
                      ) : null}
                      {signedIn ? (
                        <div className="shop-act">
                          {worn(item) ? (
                            <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => run(() => takeOff(item.slot), () => setTrying({}))}>
                              Take off
                            </button>
                          ) : unlocked(item) ? (
                            <button type="button" className="btn btn-sm" disabled={pending} onClick={() => run(() => equipItem(item.id), () => setTrying({}))}>
                              Put on
                            </button>
                          ) : item.earned ? null : (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={pending || balance < item.price}
                              title={balance < item.price ? "You need " + n(item.price - balance) + " more points" : undefined}
                              onClick={() => run(() => buyItem(item.id), () => setTrying({}))}
                            >
                              Buy
                            </button>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function Swatch({ item, username }: { item: Item; username: string }) {
  if (item.slot === "name") {
    return <PlayerName name={username} look={{ name: item.id, c1: "#5fa6ff", c2: "#d21f3c" }} className="shop-sw-name" flair={false} />;
  }
  if (item.slot === "font") {
    return <PlayerName name={username} look={{ font: item.id }} className="shop-sw-name" flair={false} />;
  }
  if (item.slot === "banner") {
    const [c1, c2] = SAMPLE[item.id] ?? ["#5fa6ff", "#d21f3c"];
    return <Banner id={item.id} c1={c1} c2={c2} seed={3} uid={"sw" + item.id} />;
  }
  if (item.slot === "effect") return <Particles kind={item.id} count={8} />;
  return <Flair id={item.id} className="shop-sw-flair" />;
}

function ColourPair({
  label,
  colours,
  a,
  b,
  two,
  disabled,
  onChange,
}: {
  label: string;
  colours: PackColour[];
  a: string;
  b: string;
  two: boolean;
  disabled: boolean;
  onChange: (a: string, b: string) => void;
}) {
  return (
    <label className="shop-colours">
      <span className="lbl">{label}</span>
      <select value={a} disabled={disabled} onChange={(e) => onChange(e.target.value, b)}>
        {colours.map((c) => (
          <option key={c.hex} value={c.hex}>{c.name}</option>
        ))}
      </select>
      {two ? (
        <select value={b} disabled={disabled} onChange={(e) => onChange(a, e.target.value)} aria-label={label + ", second"}>
          {colours.map((c) => (
            <option key={c.hex} value={c.hex}>{c.name}</option>
          ))}
        </select>
      ) : null}
    </label>
  );
}
