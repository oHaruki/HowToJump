import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { users } from "@/lib/schema";
import { DeleteAccount } from "@/components/DeleteAccount";
import { SectionHead } from "@/components/ui";
import "@/components/legal.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const session = await auth();
  if (!session?.userId) redirect("/");
  const [me] = await db.select({ username: users.username }).from(users).where(eq(users.id, session.userId));
  if (!me) redirect("/");

  return (
    <div className="view">
      <SectionHead title="Account">Signed in as {me.username}, through osu!.</SectionHead>

      <div className="legal">
        <section>
          <h2>Delete your account</h2>
          <p>This removes your profile, scores, play history, levels, points, shop items, votes and rivals from Project Aim right away. It can&apos;t be undone, and your osu! account isn&apos;t touched.</p>
          <ul>
            <li>Maps you added or suggested stay in the bank without your name.</li>
            <li>Backups drop your data as new ones replace them.</li>
            <li>Posts our bot already made on Discord stay there. Ask us if you want them removed.</li>
            <li>Signing in again starts a new, empty account.</li>
          </ul>
          <DeleteAccount username={me.username} />
        </section>
        <p className="small">What we store and why is in the <Link href="/privacy">privacy policy</Link>.</p>
      </div>
    </div>
  );
}
