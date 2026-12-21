import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Archivo, Fredoka, Geist, Geist_Mono, Orbitron, Pacifico, Pixelify_Sans } from "next/font/google";
import "./globals.css";
import { auth } from "@/lib/auth";
import { PLAYER, canUseStaffArea } from "@/lib/roles";
import { getBell } from "@/lib/queries";
import { AlphaNotice } from "@/components/AlphaNotice";
import { AuthButton } from "@/components/AuthButton";
import { ChangesBell } from "@/components/ChangesBell";
import { DiscordLink } from "@/components/DiscordLink";
import { NavLinks } from "@/components/NavLinks";
import { SITE_NAME } from "@/lib/site";
import { menuState } from "@/lib/wallet";
import { countNewPasses } from "@/lib/rival-queries";

const sans = Geist({ subsets: ["latin", "latin-ext"], variable: "--font-geist" });
const mono = Geist_Mono({ subsets: ["latin", "latin-ext"], variable: "--font-geist-mono" });
const display = Archivo({
  subsets: ["latin", "latin-ext"],
  variable: "--font-archivo",
  axes: ["wdth"],
  style: ["normal", "italic"],
});
// The shop's name fonts, loaded only where a name wears one.
const bubbly = Fredoka({ subsets: ["latin"], weight: "600", variable: "--font-bubbly", preload: false });
const pixel = Pixelify_Sans({ subsets: ["latin"], weight: "600", variable: "--font-pixel", preload: false });
const arcade = Orbitron({ subsets: ["latin"], weight: "800", variable: "--font-arcade", preload: false });
const script = Pacifico({ subsets: ["latin"], weight: "400", variable: "--font-script", preload: false });
const fonts = [sans, mono, display, bubbly, pixel, arcade, script].map((f) => f.variable).join(" ");

const DESCRIPTION =
  "Ranked osu! aim. Sixteen packs of aim maps from Stone to GOAT, graded on misscount and tracked automatically from your osu! account.";

export const metadata: Metadata = {
  title: { default: SITE_NAME, template: "%s · " + SITE_NAME },
  description: DESCRIPTION,
  openGraph: { siteName: SITE_NAME, title: SITE_NAME, description: DESCRIPTION, type: "website" },
};

export const viewport: Viewport = { themeColor: "#151515" };

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  const [bell, menu, rivalNews] = session?.userId
    ? await Promise.all([getBell(session.userId), menuState(session.userId), countNewPasses(session.userId)])
    : [null, null, 0];

  // Public destinations only. Personal and staff links live in the avatar menu.
  const links = [
    { href: "/", label: "Home" },
    { href: "/maps", label: "Maps" },
    { href: "/ladder", label: "Packs" },
    { href: "/leaderboard", label: "Leaderboard" },
    { href: "/shop", label: "Shop" },
    { href: "/how-to-play", label: "Guide", also: ["/info"] },
  ];

  return (
    <html lang="en" className={fonts}>
      <body>
        <header className="nav">
          <div className="alpha-strip">Project Aim is in alpha. Things may change from day to day.</div>
          <div className="wrap nav-in">
            <Link className="brand" href="/">
              <span className="brand-mark" />
              Project Aim
            </Link>
            <NavLinks links={links} extra={<DiscordLink label="Join our Discord" />} />
            <div className="nav-tools">
              <DiscordLink />
              {bell ? (
                <ChangesBell changes={bell.changes} seenAt={bell.seenAt?.toISOString() ?? null} />
              ) : null}
              <AuthButton
                isStaff={canUseStaffArea(session)}
                user={
                  session?.userId
                    ? {
                        name: session.user?.name ?? "",
                        image: session.user?.image ?? null,
                        roleName: session.roleNames.join(" · ") || PLAYER.name,
                        osuUserId: session.osuUserId,
                        look: menu?.look ?? {},
                        tierOrder: menu?.mainTier ?? null,
                        points: menu?.points ?? 0,
                        rivalNews,
                      }
                    : null
                }
              />
            </div>
          </div>
        </header>

        <AlphaNotice />

        <main className="wrap">{children}</main>

        <footer className="wrap">
          <div className="row spread">
            <span>Project Aim · art by MeiQuing</span>
            <DiscordLink label="Join our Discord" />
            <span className="row">
              <Link href="/privacy">Privacy</Link>
              <Link href="/terms">Terms</Link>
            </span>
            <span>Scores come straight from osu!</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
