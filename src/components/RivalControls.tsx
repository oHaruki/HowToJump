"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { addRivalByName, markRivalsSeen, setRival } from "@/lib/rival-actions";

/** Adds a rival by name. */
export function RivalAdd({ full }: { full: boolean }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="rv-add"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await addRivalByName(name);
          setError(res.error ?? null);
          if (!res.error) setName("");
        });
      }}
    >
      <div>
        <input
          type="text"
          value={name}
          maxLength={64}
          autoComplete="off"
          placeholder="Player name"
          aria-label="Player name"
          disabled={full}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn btn-primary" type="submit" disabled={full || pending || !name.trim()}>
          Add rival
        </button>
      </div>
      <p className="small" role="status">{full ? "Your list is full. Remove someone to add another." : error}</p>
    </form>
  );
}

/** Makes a player a rival, or stops it. */
export function RivalToggle({ osuUserId, on }: { osuUserId: number; on: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="rv-toggle">
      {error ? <span className="small" role="status">{error}</span> : null}
      <button
        className={"btn btn-sm" + (on ? "" : " btn-primary")}
        type="button"
        disabled={pending}
        onClick={() => start(async () => setError((await setRival(osuUserId, !on)).error ?? null))}
      >
        {on ? "Remove rival" : "Add as rival"}
      </button>
    </span>
  );
}

/** Clears the menu's count once the page is on screen. */
export function RivalsSeen({ renderedAt, news }: { renderedAt: string; news: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!news || document.visibilityState !== "visible") return;
    void markRivalsSeen(renderedAt).then(() => router.refresh());
  }, [router, renderedAt, news]);
  return null;
}

/** The first rows of a list, and a button for the rest. */
export function RivalRows({ rows, first = 10 }: { rows: ReactNode[]; first?: number }) {
  const [all, setAll] = useState(false);
  return (
    <div className="rv-rows">
      {all ? rows : rows.slice(0, first)}
      {!all && rows.length > first ? (
        <button className="btn rv-more" type="button" onClick={() => setAll(true)}>
          Show all {rows.length}
        </button>
      ) : null}
    </div>
  );
}
