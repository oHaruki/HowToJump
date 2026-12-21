import type { Metadata } from "next";
import Link from "next/link";
import { Operator } from "@/components/Operator";
import { SectionHead } from "@/components/ui";
import "@/components/legal.css";

export const metadata: Metadata = { title: "Privacy policy" };

export default function PrivacyPage() {
  return (
    <div className="view">
      <SectionHead title="Privacy policy">
        What Project Aim stores about you, why, who else sees it, and how to get it removed. Last updated 21 December 2026.
      </SectionHead>

      <div className="legal">
        <section>
          <h2>The short version</h2>
          <ul>
            <li>You sign in with osu!. We never see your osu! password or your email address.</li>
            <li>We store your osu! profile basics and your plays on maps in our bank. Your profile and scores are public.</li>
            <li>There are no ads, no analytics and no tracking cookies, and we don&apos;t sell data.</li>
            <li>You can delete your account yourself at any time on the <Link href="/account">account page</Link>.</li>
          </ul>
        </section>

        <section>
          <h2>Who is responsible</h2>
          <p>Project Aim is a fan project and is not run by osu! or ppy Pty Ltd. The person responsible for your data is:</p>
          <Operator />
        </section>

        <section>
          <h2>What we store and why</h2>
          <p><b>Your account.</b> When you sign in, osu! sends us your osu! user ID, username, avatar link, country and global rank. We need these to give you an account and a profile.</p>
          <p><b>Your plays.</b> Once you have an account, the site regularly checks your osu! play count and reads your recent plays, whether or not you are signed in at that moment. We keep the plays on maps in our bank, fails included: misses, accuracy, combo, mods, grade and time. From them we work out your levels, ranks, points and their history. This is what the site is for.</p>
          <p><b>What you do here.</b> We store the pack votes you cast, maps you suggest, rivals you pick, points you spend, shop items you own and wear, and when you last opened your profile, notifications and rivals page, so we can show what is new.</p>
          <p><b>Staff.</b> For team members we also store their role, the links they choose to show, and a log of staff actions such as adding a map or removing a score. A staff member can be added by osu! name before they first sign in, using their public osu! profile.</p>
          <p><b>Moderation.</b> If an account is banned or a score is hidden or deleted, we store that and, where given, the reason.</p>
          <p><b>Technical data.</b> Like any website, our servers and Cloudflare receive your IP address, browser type and the page you asked for. This is used to deliver the site and keep it safe from attacks.</p>
        </section>

        <section>
          <h2>Our legal basis</h2>
          <ul>
            <li><b>Providing the service</b> (Art. 6(1)(b) GDPR): your account, plays, levels, leaderboards, votes, rivals and the shop.</li>
            <li><b>Our legitimate interests</b> (Art. 6(1)(f) GDPR): security, server logs, backups, moderation, the staff log, loading images from osu!, and posting results to our Discord. Our interest is a fair, working and safe site.</li>
          </ul>
          <p>You don&apos;t have to give us any data. Without an account you can still browse the site, but we can&apos;t track your scores. Levels and ranks are worked out automatically from your plays. They only affect your standing on this site and have no legal effect on you.</p>
        </section>

        <section>
          <h2>What is public</h2>
          <p>Anyone can see your username, avatar, country, scores, levels, ranks and equipped shop items, on the site and through our Discord bot. New scores and first places may be posted to our Discord server. Your list of rivals and your points history are not shown to other players.</p>
        </section>

        <section>
          <h2>Who else receives data</h2>
          <ul>
            <li><b>osu! (ppy Pty Ltd, Australia).</b> Handles your sign in and gives us your profile and plays. Avatars, flags and map covers load straight from osu!&apos;s servers, so osu! receives your IP address when you view our pages. See the <a href="https://osu.ppy.sh/legal/en/Privacy" target="_blank" rel="noopener noreferrer">osu! privacy policy</a>.</li>
            <li><b>Cloudflare, Inc. (USA).</b> All traffic to the site passes through Cloudflare, which protects and speeds it up. See the <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer">Cloudflare privacy policy</a>.</li>
            <li><b>IONOS SE (Germany).</b> Rents us the server the site and its database run on.</li>
            <li><b>Discord.</b> Receives the scores and usernames our bot posts. If you use a bot command, Discord sends us the command. We use it to answer and don&apos;t store your Discord account in our database. See the <a href="https://discord.com/privacy" target="_blank" rel="noopener noreferrer">Discord privacy policy</a>.</li>
          </ul>
          <p>Some of these are outside the EU. For the USA, transfers rely on the EU-US Data Privacy Framework where the company is certified, and otherwise on the EU&apos;s standard contractual clauses. Data exchanged with osu! in Australia is needed to provide the service you asked for (Art. 49(1)(b) GDPR).</p>
        </section>

        <section>
          <h2>Cookies and browser storage</h2>
          <p>We only use what the site needs to work, so there is no cookie banner:</p>
          <ul>
            <li><b>Sign in cookies</b> (names containing &quot;authjs&quot;) keep you signed in for up to 30 days and protect the sign in. The session cookie is encrypted and also holds the access osu! granted us. We don&apos;t save that access in our database.</li>
            <li><b>pack_view</b> remembers whether you picked the list or the grid, for a year.</li>
            <li><b>alpha-notice-seen</b>, in your browser&apos;s local storage, remembers that you closed the alpha notice. It stays until you clear it.</li>
            <li>Cloudflare may set a short-lived security cookie to tell people from bots.</li>
          </ul>
        </section>

        <section>
          <h2>How long we keep it</h2>
          <ul>
            <li><b>Account, plays and everything tied to them:</b> until you delete your account or the site shuts down. Maps you added or suggested stay, without your name. Posts on Discord stay until you ask us to remove them.</li>
            <li><b>Sync records</b> (when we checked your plays and what we found): 30 days.</li>
            <li><b>Database backups:</b> made daily, and only the newest 14 are kept. Deleted data disappears from them as they are replaced.</li>
            <li><b>Server logs:</b> until the server&apos;s regular log rotation overwrites them.</li>
            <li><b>Staff log and bans:</b> as long as they are needed to trace changes and keep the boards fair.</li>
          </ul>
        </section>

        <section>
          <h2>Your rights</h2>
          <p>Under the GDPR you can ask for a copy of your data, have it corrected or deleted, have its use restricted, and receive it in a form you can take elsewhere. <b>You can object at any time to anything we do based on our legitimate interests.</b></p>
          <p>You can delete your account on the <Link href="/account">account page</Link>. For anything else, write to us using the contact above. We answer within one month and may ask you to show that the osu! account is yours. You can also ask us to only stop tracking new plays. Removing Project Aim in your osu! account settings ends the access you gave us, but doesn&apos;t delete what is already stored here.</p>
          <p>If you think we handle your data wrongly, you can complain to the data protection authority where you live, where you work, or where the problem happened.</p>
        </section>

        <section>
          <h2>Changes</h2>
          <p>We update this page when the site changes how it uses data, and change the date at the top. We announce bigger changes on the site or on Discord. The rules for using the site are in the <Link href="/terms">terms of service</Link>.</p>
        </section>
      </div>
    </div>
  );
}
