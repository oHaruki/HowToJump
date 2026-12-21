import { Suspense } from "react";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { can } from "@/lib/roles";
import {
  getBankPage, getFacets, getGains, getPackVotes, getRecommendations, getTierCounts, type BankPage,
} from "@/lib/queries";
import { bankFiltersFrom, bankPageFrom, bankQueryFrom, type Search } from "@/lib/bank-params";
import { TIERS } from "@/lib/tiers";
import { Loading, SectionHead } from "@/components/ui";
import { MapList } from "@/components/MapList";
import { BankFilters } from "@/components/BankFilters";
import { BankPager } from "@/components/BankPager";
import { BankCount } from "@/components/BankCount";
import { ForYou } from "@/components/ForYou";
import { MapTile } from "@/components/MapTile";
import { ViewSwitch } from "@/components/ViewSwitch";
import { PACK_VIEW_COOKIE, packView } from "@/lib/view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Map bank" };

export default async function MapsPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const sp = await searchParams;
  const query = bankQueryFrom(sp);
  const page = bankPageFrom(sp);

  /*
   * Started, deliberately not awaited. The promise goes to a suspended
   * child, so the heading and the filter bar are sent and usable while the
   * rows are still being fetched.
   */
  const filters = bankFiltersFrom(sp);
  const bank = getBankPage(filters, page);

  // These two are aggregates over one table, and the bar cannot be drawn
  // without them, so they are worth waiting for.
  const [facets, tierCounts] = await Promise.all([getFacets(), getTierCounts()]);

  // Counts keyed by slug, so the picker can show how full each pack is.
  const packCounts: Record<string, number> = {};
  for (const t of TIERS) packCounts[t.slug] = tierCounts.get(t.order) ?? 0;

  return (
    <div className="view">
      <SectionHead title="Every judged entry" />

      <Suspense fallback={null}>
        <Picks />
      </Suspense>

      <BankFilters
        packCounts={packCounts}
        facets={facets}
        count={<Suspense fallback="…"><BankCount bank={bank} /></Suspense>}
      />

      {/* Keyed on the filters, so changing one shows the wait again rather
          than leaving the previous page's maps sitting there. */}
      <Suspense key={query + "#" + page} fallback={<Loading label="Loading maps" />}>
        <Maps bank={bank} query={query} showAdded={filters.sort !== "pack"} />
      </Suspense>
    </div>
  );
}

async function Maps({
  bank,
  query,
  showAdded,
}: {
  bank: Promise<BankPage>;
  query: string;
  showAdded: boolean;
}) {
  const [b, session, jar] = await Promise.all([bank, auth(), cookies()]);
  const userId = session?.userId ?? null;
  const view = packView(jar.get(PACK_VIEW_COOKIE)?.value);
  const votes = view === "list" ? await getPackVotes(b.rows.map((r) => r.entryId), userId) : new Map();
  return (
    <>
      {b.rows.length ? (
        <div className="pk-toolbar">
          <span />
          <ViewSwitch view={view} />
        </div>
      ) : null}
      {view === "grid" && b.rows.length ? (
        <div className="tile-grid">
          {b.rows.map((m) => (
            <MapTile key={m.entryId} map={m} />
          ))}
        </div>
      ) : (
        <MapList
          rows={b.rows}
          votes={votes}
          signedIn={userId != null}
          staff={can(session, "maps.vote")}
          showAdded={showAdded}
        />
      )}
      <BankPager
        page={b.page}
        pageCount={b.pageCount}
        total={b.total}
        pageSize={b.pageSize}
        query={query}
      />
    </>
  );
}

/** Map picks for the signed in player. */
async function Picks() {
  const session = await auth();
  if (!session?.userId) return null;
  const [recs, gains] = await Promise.all([getRecommendations(session.userId), getGains(session.userId)]);
  return <ForYou initial={recs} gains={gains} className="maps-for-you" />;
}
