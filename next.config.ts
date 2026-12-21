import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  // A production build writes over .next, which breaks a dev server running
  // against the same directory. Set NEXT_DIST_DIR to build somewhere else.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Asked for again each time, so a cached icon can't be opened by its address.
  headers: async () => [
    { source: "/ranks/:path*", headers: [{ key: "Cache-Control", value: "private, no-cache" }] },
  ],
  // Files the profile card reads from disk, which the standalone build would leave out.
  outputFileTracingIncludes: { "/u/[osuUserId]/card": ["./src/assets/**/*"] },
  images: {
    // osu! serves all beatmap cover art from this host.
    remotePatterns: [{ protocol: "https", hostname: "assets.ppy.sh" }],
  },
};

export default config;
