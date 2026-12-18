import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getDailyDays, getDailyMap } from "@/lib/queries";
import { isAdmin } from "@/lib/roles";
import { addDays, dayKey, DAILY_GAP } from "@/lib/daily";
import { SectionHead } from "@/components/ui";
import { DailyCalendar } from "@/components/DailyCalendar";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Map of the day" };

/** "YYYY-MM" from the query, or this month. */
function monthOf(m: string | undefined, today: string): string {
  return m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : today.slice(0, 7);
}

/** The month after (+1) or before (-1) "YYYY-MM". */
function shiftMonth(month: string, by: number): string {
  const d = new Date(month + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}

/** The map of the day on a calendar, set by hand or left to the daily pick. */
export default async function DailyPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  if (!isAdmin(await auth())) redirect("/staff");

  const today = dayKey();
  const month = monthOf((await searchParams).m, today);
  const first = month + "-01";
  // Weeks run Monday to Sunday.
  const start = addDays(first, -((new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7));
  const next = shiftMonth(month, 1) + "-01";
  const end = addDays(next, (7 - ((new Date(next + "T00:00:00Z").getUTCDay() + 6) % 7)) % 7);

  await getDailyMap(today);
  const days = await getDailyDays(start, end, today);

  return (
    <>
      <SectionHead label="Admin" title="Map of the day">
        Each day at midnight UTC the home page shows a new map. Left alone, the
        packs take turns, never two neighbouring packs on following days, and the
        day&apos;s map is drawn from its pack without repeating one from the last{" "}
        {DAILY_GAP} days. Pick a day to set its map yourself.
      </SectionHead>
      <DailyCalendar
        days={days}
        month={month}
        today={today}
        prev={shiftMonth(month, -1)}
        next={shiftMonth(month, 1)}
      />
    </>
  );
}
