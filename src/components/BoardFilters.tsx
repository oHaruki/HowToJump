"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";

const countryName = (code: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** The leaderboard's name search and country picker, both kept in the URL. */
export function BoardFilters({
  countries,
  search,
}: {
  countries: Array<{ code: string; n: number }>;
  /** Off on the scores board, which has no name search. */
  search: boolean;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const q = params.get("q") ?? "";
  const country = params.get("country") ?? "";
  const [draft, setDraft] = useState(q);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => setDraft(q), [q]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    const s = next.toString();
    start(() => router.replace(s ? "/leaderboard?" + s : "/leaderboard", { scroll: false }));
  };
  const type = (v: string) => {
    setDraft(v);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => set("q", v.trim()), 300);
  };

  return (
    <div className="lb-filters" data-pending={pending || undefined}>
      {search ? (
        <input
          type="search"
          value={draft}
          maxLength={40}
          placeholder="Find a player"
          aria-label="Find a player"
          onChange={(e) => type(e.target.value)}
        />
      ) : null}
      <select value={country} aria-label="Country" onChange={(e) => set("country", e.target.value)}>
        <option value="">All countries</option>
        {country && !countries.some((c) => c.code === country) ? (
          <option value={country}>{countryName(country)}</option>
        ) : null}
        {countries.map((c) => (
          <option key={c.code} value={c.code}>
            {countryName(c.code)} ({c.n})
          </option>
        ))}
      </select>
    </div>
  );
}
