import type { Metadata } from "next";
import Link from "next/link";
import { Operator } from "@/components/Operator";
import { SectionHead } from "@/components/ui";
import "@/components/legal.css";

export const metadata: Metadata = { title: "Terms of service" };

export default function TermsPage() {
  return (
    <div className="view">
      <SectionHead title="Terms of service">
        The rules for using Project Aim. Last updated 21 December 2026.
      </SectionHead>

      <div className="legal">
        <section>
          <h2>Who we are</h2>
          <p>Project Aim is a free fan project for osu! players. It is not run, endorsed or sponsored by osu! or ppy Pty Ltd. It is operated by:</p>
          <Operator />
          <p>These terms apply between you and the operator when you sign in and use the site.</p>
        </section>

        <section>
          <h2>Your account</h2>
          <ul>
            <li>You need an osu! account, and you must follow osu!&apos;s own rules, including its minimum age.</li>
            <li>If you are under 18, make sure a parent or guardian is fine with you using the site.</li>
            <li>Only sign in with an osu! account that is yours.</li>
            <li>Signing in tells us to track your osu! plays on maps in our bank and to show them publicly. The <Link href="/privacy">privacy policy</Link> has the details.</li>
            <li>You can stop at any time by deleting your account on the <Link href="/account">account page</Link>.</li>
          </ul>
        </section>

        <section>
          <h2>Fair play</h2>
          <p>Please don&apos;t:</p>
          <ul>
            <li>cheat, use modified game clients, or have someone else play on your account;</li>
            <li>manipulate votes, points or leaderboards, or abuse bugs instead of reporting them;</li>
            <li>attack or overload the site, or try to reach data that isn&apos;t yours;</li>
            <li>submit links or text that are illegal, hateful or meant to harass someone.</li>
          </ul>
          <p>If you break these rules we can hide or remove scores, take back points and items, or ban the account, depending on how serious it is. If you think we got it wrong, contact us and we will look at it again.</p>
        </section>

        <section>
          <h2>Points and shop items</h2>
          <p>Points are earned by playing and only work on this site. They can&apos;t be bought, sold, transferred or exchanged for money, and neither can shop items. Prices, rewards and items may change.</p>
        </section>

        <section>
          <h2>The site is in alpha</h2>
          <p>Packs, maps, levels, ranks and the shop can change, and levels may be recalculated. We can&apos;t promise that the site is always online, free of errors or kept running forever. If we shut it down, we will try to say so in advance.</p>
        </section>

        <section>
          <h2>Content</h2>
          <p>osu!, beatmaps, songs, cover art and avatars belong to their owners. If something on the site infringes your rights, contact us and we will check it and remove it where needed.</p>
          <p>What you submit, such as map suggestions and votes, stays yours. You allow us to store, show and use it to run the site, free of charge.</p>
        </section>

        <section>
          <h2>Liability</h2>
          <p>We are fully liable for intent and gross negligence, for injury to life, body or health, and wherever the law doesn&apos;t allow a limit. For slight negligence we are only liable if we break a duty that is essential to this agreement, and only for the damage that was typical and foreseeable. Otherwise we are not liable for slight negligence.</p>
        </section>

        <section>
          <h2>Changes and law</h2>
          <p>We may update these terms, for example when features change or the law requires it. We announce important changes on the site or on Discord before they apply. If you don&apos;t agree, you can stop using the site and delete your account.</p>
          <p>The law of the country where the operator lives applies. If you are a consumer, you keep the protection of the mandatory laws of the country you live in. If one part of these terms is invalid, the rest still applies.</p>
        </section>
      </div>
    </div>
  );
}
