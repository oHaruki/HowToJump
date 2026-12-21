"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { BackfillForm } from "@/components/BackfillForm";
import { Banner } from "@/components/Banner";
import { PlayerName } from "@/components/PlayerName";
import { RankIcon } from "@/components/RankIcon";
import { tierByOrder } from "@/lib/tiers";
import type { Look } from "@/lib/cosmetics";
import "./usermenu.css";

export type MenuUser = {
  name: string;
  image: string | null;
  roleName: string;
  osuUserId: number;
  look: Look;
  tierOrder: number | null;
  points: number;
  /** Maps a rival passed them on since they last opened the rivals page. */
  rivalNews: number;
};

/**
 * The avatar opens a menu; signing out is a choice inside it. Sign out is a
 * form posting to a server action, so
 * it still works without JavaScript. Adding an older score opens a dialog.
 */
export function UserMenu({
  user,
  isStaff,
  signOutAction,
}: {
  user: MenuUser;
  isStaff: boolean;
  signOutAction: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const tier = tierByOrder(user.tierOrder);
  const look = user.look;
  const wrap = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    if (!adding) return;
    dialog.current?.showModal();
    dialog.current?.querySelector("input")?.focus();
  }, [adding]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        className="tool userbtn"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {user.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="av" src={user.image} alt="" />
        ) : null}
        <span className="userbtn-name">{user.name}</span>
      </button>

      {open ? (
        <div className="menu" role="menu">
          <Link
            className="um-card"
            href="/me"
            role="menuitem"
            onClick={() => setOpen(false)}
            style={{ "--tier": tier ? tier.color : "#777" } as CSSProperties}
          >
            <div className="um-art">
              {look.banner && look.b1 && look.b2 && look.seed ? (
                <Banner id={look.banner} c1={look.b1} c2={look.b2} seed={look.seed} uid="um" />
              ) : null}
            </div>
            <div className="um-id">
              {user.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="um-av" src={user.image} alt="" />
              ) : (
                <span className="um-av" />
              )}
              <div className="um-who">
                <PlayerName name={user.name} look={look} className="um-name" />
                <span className="um-role">{user.roleName}</span>
              </div>
            </div>
            <div className="um-stats">
              <span>
                <RankIcon tier={tier} size={18} />
                {tier ? tier.name : "Unranked"}
              </span>
              <span>
                <b>{user.points.toLocaleString("en")}</b> points
              </span>
            </div>
          </Link>

          <Link className="menu-item" href="/me" role="menuitem" onClick={() => setOpen(false)}>
            My profile
          </Link>
          <Link className="menu-item" href="/rivals" role="menuitem" onClick={() => setOpen(false)}>
            Rivals
            {user.rivalNews ? (
              <span className="um-badge" aria-label={user.rivalNews + " new"}>{user.rivalNews}</span>
            ) : null}
          </Link>
          <Link className="menu-item" href="/shop" role="menuitem" onClick={() => setOpen(false)}>
            Shop
          </Link>
          <button
            className="menu-item"
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setAdding(true);
            }}
          >
            Add an older score
          </button>
          {isStaff ? (
            <Link
              className="menu-item"
              href="/staff"
              role="menuitem"
              onClick={() => setOpen(false)}
            >
              Staff area
            </Link>
          ) : null}
          <a
            className="menu-item"
            href={"https://osu.ppy.sh/users/" + user.osuUserId}
            target="_blank"
            rel="noopener noreferrer"
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            osu! profile<span className="um-ext" aria-hidden="true">↗</span>
          </a>

          <Link className="menu-item" href="/account" role="menuitem" onClick={() => setOpen(false)}>
            Account
          </Link>

          <hr className="sep" />
          <form action={signOutAction}>
            <button className="menu-item danger" type="submit" role="menuitem">
              Sign out
            </button>
          </form>
        </div>
      ) : null}

      {/* Closes on a click that both starts and ends on the backdrop. */}
      <dialog
        ref={dialog}
        className="dialog"
        aria-labelledby="backfill-title"
        onClose={() => setAdding(false)}
        onMouseDown={(e) => {
          pressedBackdrop.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          if (pressedBackdrop.current && e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        {adding ? (
          <div className="dialog-in">
            <div className="dialog-head">
              <h2 id="backfill-title">Add an older score</h2>
              <button
                className="tool"
                type="button"
                aria-label="Close"
                onClick={() => dialog.current?.close()}
              >
                ✕
              </button>
            </div>
            <p className="small">
              Plays are picked up from when you connect. For one from before that, or one the
              site missed, paste the score&apos;s osu! link. It has to be your own pass on a bank
              map, with the mods the map is banked under.
            </p>
            <BackfillForm />
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
