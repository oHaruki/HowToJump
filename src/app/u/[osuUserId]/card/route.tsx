import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { userLevels, users } from "@/lib/schema";
import { MAIN_LEVEL, levelValue } from "@/lib/levels";
import { getPlayerTallies, getRankOf } from "@/lib/queries";
import { snapshotOf } from "@/lib/progress";
import { SITE_NAME } from "@/lib/site";
import { CATEGORIES, TIERS, shortCategory, tierByOrder } from "@/lib/tiers";

export const dynamic = "force-dynamic";

const WIDTH = 1200;
const HEIGHT = 630;

const asset = (path: string) => readFile(join(process.cwd(), "src/assets", path));
const dataUri = (type: string, data: Buffer) => "data:" + type + ";base64," + data.toString("base64");
const fmt = (n: number) => Math.round(n).toLocaleString("en");

/** A pack colour a quarter of the way to white, so the dark ones show on the card. */
const lighten = (hex: string) =>
  "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.75 + 64).toString(16).padStart(2, "0")).join("");

/** The image types the card can draw, by their first bytes. */
function imageType(data: Buffer): string | null {
  if (data.subarray(0, 4).toString("hex") === "89504e47") return "image/png";
  if (data.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (data.subarray(0, 4).toString("latin1") === "GIF8") return "image/gif";
  return null;
}

/** A player's avatar as a data URI, or null when osu! doesn't serve one the card can draw. */
async function avatar(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const data = Buffer.from(await res.arrayBuffer());
    const type = imageType(data);
    return type && dataUri(type, data);
  } catch {
    return null;
  }
}

const RADAR = 340;
const R = 105;

function corner(i: number, n: number, r: number): [number, number] {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
  return [RADAR / 2 + r * Math.cos(a), RADAR / 2 + r * Math.sin(a)];
}
const polygon = (points: Array<[number, number]>) => points.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");

/** The image a link to a profile unfolds into: the player, their level and their categories. */
export async function GET(_req: Request, { params }: { params: Promise<{ osuUserId: string }> }) {
  const osuUserId = Number((await params).osuUserId);
  if (!Number.isSafeInteger(osuUserId) || osuUserId <= 0) return new Response(null, { status: 404 });
  const [player] = await db
    .select({ id: users.id, username: users.username, avatarUrl: users.avatarUrl })
    .from(users)
    .where(and(eq(users.osuUserId, osuUserId), isNull(users.bannedAt)));
  if (!player) return new Response(null, { status: 404 });

  const [levelRows, standing, tallies, face, medium, heavy] = await Promise.all([
    db.select().from(userLevels).where(eq(userLevels.userId, player.id)),
    getRankOf(player.id, MAIN_LEVEL),
    getPlayerTallies([player.id]),
    avatar(player.avatarUrl),
    asset("archivo-500.ttf"),
    asset("archivo-800.ttf"),
  ]);
  const levels = snapshotOf(levelRows);
  const main = levels[MAIN_LEVEL];
  const tier = tierByOrder(main.tierOrder);
  const icon = dataUri("image/png", await asset("ranks/" + (tier?.slug ?? "unranked") + ".png"));
  const color = lighten(tier?.color ?? "#777777");
  const progress = main.progress ?? 100;
  const tally = tallies.get(player.id);
  const n = CATEGORIES.length;
  const values = CATEGORIES.map((c) => levelValue(levels[c]) / TIERS.length);
  const facts: Array<[string, string]> = [
    [standing ? "#" + fmt(standing.rank) : "–", "leaderboard"],
    [fmt(main.exp), "EXP"],
    [fmt(tally?.clears ?? 0), "maps cleared"],
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "52px 60px",
          justifyContent: "space-between", fontFamily: "Archivo", color: "#a7aab1",
          backgroundColor: "#111214", backgroundImage: "linear-gradient(135deg, " + color + "3d, #11121400 60%)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column", width: 640 }}>
            <div style={{ display: "flex", alignItems: "center" }}>
              {face ? (
                // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
                <img src={face} width={112} height={112} style={{ borderRadius: 28, objectFit: "cover" }} />
              ) : (
                <div style={{ width: 112, height: 112, borderRadius: 28, backgroundColor: "#2d2d2d" }} />
              )}
              <div
                style={{
                  marginLeft: 28, fontSize: player.username.length > 11 ? 60 : 72, fontWeight: 800, color: "#f2f3f5",
                }}
              >
                {player.username}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", marginTop: 40 }}>
              {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
              <img src={icon} width={160} height={160} />
              <div style={{ display: "flex", flexDirection: "column", marginLeft: 26 }}>
                <div style={{ display: "flex", fontSize: 58, fontWeight: 800, color: "#f2f3f5" }}>
                  {tier?.name ?? "Unranked"}
                </div>
                <div style={{ display: "flex", marginTop: 14, width: 400, height: 14, borderRadius: 7, backgroundColor: "#ffffff1f" }}>
                  <div style={{ width: progress * 4, height: 14, borderRadius: 7, backgroundColor: color }} />
                </div>
                <div style={{ display: "flex", marginTop: 12, fontSize: 24 }}>
                  {main.progress == null
                    ? "Top pack"
                    : main.progress + "% to " + (tierByOrder((main.tierOrder ?? 0) + 1)?.name ?? "the top")}
                </div>
              </div>
            </div>
          </div>
          <div style={{ display: "flex", position: "relative", width: RADAR, height: RADAR, marginRight: 64 }}>
            <svg width={RADAR} height={RADAR} viewBox={"0 0 " + RADAR + " " + RADAR}>
              {[0.25, 0.5, 0.75, 1].map((ring) => (
                <polygon
                  key={ring}
                  points={polygon(CATEGORIES.map((_, i) => corner(i, n, R * ring)))}
                  fill="none"
                  stroke="#ffffff"
                  strokeOpacity={0.16}
                />
              ))}
              <polygon
                points={polygon(values.map((v, i) => corner(i, n, R * v)))}
                fill={color}
                fillOpacity={0.35}
                stroke={color}
                strokeWidth={3}
              />
            </svg>
            {CATEGORIES.map((c, i) => {
              const [cx, y] = corner(i, n, R + 32);
              // Labels beside the shape move out, clear of its edge.
              const x = cx + (Math.abs(cx - RADAR / 2) < 1 ? 0 : cx > RADAR / 2 ? 44 : -44);
              return (
                <div
                  key={c}
                  style={{
                    position: "absolute", left: x - 80, top: y - 14, width: 160, display: "flex",
                    justifyContent: "center", fontSize: 21, color: "#c3c6cc",
                  }}
                >
                  {shortCategory(c)}
                </div>
              );
            })}
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
          <div style={{ display: "flex" }}>
            {facts.map(([value, label]) => (
              <div key={label} style={{ display: "flex", flexDirection: "column", marginRight: 60 }}>
                <div style={{ display: "flex", fontSize: 46, fontWeight: 800, color: "#f2f3f5" }}>{value}</div>
                <div style={{ display: "flex", fontSize: 23 }}>{label}</div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", fontSize: 28, fontWeight: 800, color: "#f2f3f5" }}>{SITE_NAME}</div>
        </div>
      </div>
    ),
    {
      width: WIDTH,
      height: HEIGHT,
      fonts: [
        { name: "Archivo", data: medium, weight: 500 },
        { name: "Archivo", data: heavy, weight: 800 },
      ],
      headers: { "Cache-Control": "public, max-age=3600" },
    },
  );
}
