import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { shopState } from "@/lib/wallet";
import { coloursFor, type Look } from "@/lib/cosmetics";
import { POINTS } from "@/lib/points";
import { Shop } from "@/components/Shop";
import { SectionHead } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Shop" };

const n = (v: number) => v.toLocaleString("en");

/** What the preview wears for a visitor who isn't signed in. */
const SAMPLE: Look = { name: "n-grad", banner: "flow", flair: "note", c1: "#ffb84d", c2: "#d21f3c", b1: "#f19bc2", b2: "#5fa6ff", seed: 7 };

/** How points are earned, in the order a player meets them. */
const EARN: Array<[string, string]> = [
  ["Pass a bank map", n(POINTS.pass)],
  ["Fail past halfway", n(POINTS.fail)],
  ["First bank play of the day", n(POINTS.firstOfDay)],
  ["Each day in a row you play", "+" + POINTS.streakStep + ", up to +" + POINTS.streakMost],
  ["Play the map of the day", n(POINTS.daily)],
  ["New personal best on a map", n(POINTS.best)],
  ["First clear of a map", n(POINTS.clear)],
  ["First full combo on a map", n(POINTS.fc)],
  ["Reach a new pack", n(POINTS.pack)],
];

/** The shop: points earned from plays, spent on how your name and profile look. */
export default async function ShopPage() {
  const session = await auth();
  const state = session?.userId ? await shopState(session.userId) : null;

  return (
    <div className="view">
      <SectionHead title="Shop">
        Every play on a bank map earns points. Spend them on how your name looks on the boards and on a banner for your profile.
      </SectionHead>

      <Shop
        signedIn={state != null}
        balance={state?.balance ?? 0}
        username={state?.username ?? "your name"}
        avatarUrl={state?.avatarUrl ?? null}
        look={state?.look ?? SAMPLE}
        owned={[...(state?.owned ?? [])]}
        unlocks={state?.unlocks ?? { goat: false, crown: false, packup: false, crowns: 0 }}
        colours={coloursFor(state?.mainTier ?? null)}
        history={(state?.history ?? []).map((h) => ({ ...h, at: h.at.toISOString() }))}
        earn={
          <div className="box shop-earn">
            <h2>How to earn points</h2>
            <p className="small">
              Points come from your plays on bank maps, picked up by the same sync that tracks your scores.
            </p>
            <table className="shop-rules">
              <tbody>
                {EARN.map(([what, pts]) => (
                  <tr key={what}>
                    <td>{what}</td>
                    <td>{pts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">
              Plays pay up to {n(POINTS.playsPerDay)} points a day, and the same map pays at most {POINTS.timesPerMap} times a day. Plays with No Fail, Relax, Autopilot or other refused mods don&apos;t pay. Days count in UTC. At launch, every player got {POINTS.launchPerMap} points for each map already on their profile, up to {n(POINTS.launchMost)}.
            </p>
          </div>
        }
      />
    </div>
  );
}
