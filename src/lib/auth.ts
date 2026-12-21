import NextAuth from "next-auth";
import type { OAuthConfig } from "next-auth/providers";
// Pulls the JWT module into the program so the augmentation below resolves.
import type {} from "next-auth/jwt";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/schema";
import { fetchMe, type OsuMe } from "@/lib/osu/client";
import { getRoles } from "@/lib/queries";
import { can, isAdmin, type Permission, type RoleView } from "@/lib/roles";

declare module "next-auth/jwt" {
  interface JWT {
    userId: number;
    osuUserId: number;
    osuAccessToken?: string;
    osuRefreshToken?: string;
    osuExpiresAt?: number;
  }
}

declare module "next-auth" {
  // These sit at the top level rather than under `user`, because next-auth
  // already declares `user: User` and redeclaring it collapses the field.
  interface Session {
    userId: number;
    osuUserId: number;
    /** Every role held, highest first: "admin", "helper" or a custom role's key. */
    roles: string[];
    roleNames: string[];
    /** What the roles grant between them. */
    permissions: Permission[];
    osuAccessToken?: string;
  }
}

/** The osu! OAuth provider. "identify" covers user ID, name, avatar and rank. */
const osu: OAuthConfig<OsuMe> = {
  id: "osu",
  name: "osu!",
  type: "oauth",
  authorization: {
    url: "https://osu.ppy.sh/oauth/authorize",
    params: { scope: "identify public", response_type: "code" },
  },
  token: "https://osu.ppy.sh/oauth/token",
  userinfo: "https://osu.ppy.sh/api/v2/me/osu",
  clientId: process.env.OSU_CLIENT_ID,
  clientSecret: process.env.OSU_CLIENT_SECRET,
  checks: ["state"],
  profile(profile) {
    return {
      id: String(profile.id),
      name: profile.username,
      email: null,
      image: profile.avatar_url,
    };
  },
};

const bootstrapAdmins = new Set(
  (process.env.BOOTSTRAP_ADMINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

/** Creates the local row on first sign in, refreshes the cached profile after. */
async function upsertUser(me: OsuMe): Promise<{ id: number }> {
  const existing = await db.query.users.findFirst({
    where: eq(users.osuUserId, me.id),
  });

  const patch = {
    username: me.username,
    avatarUrl: me.avatar_url,
    countryCode: me.country_code,
    globalRank: me.statistics?.global_rank ?? null,
    updatedAt: new Date(),
  };

  if (existing) {
    await db.update(users).set(patch).where(eq(users.id, existing.id));
    return { id: existing.id };
  }

  const roles = bootstrapAdmins.has(String(me.id)) ? ["admin"] : [];
  const [created] = await db
    .insert(users)
    .values({ osuUserId: me.id, roles, ...patch })
    .returning({ id: users.id });
  return { id: created.id };
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [osu],
  session: { strategy: "jwt" },
  pages: { signIn: "/", error: "/" },
  callbacks: {
    async jwt({ token, account }) {
      // Only runs on sign in, when the account object is present.
      if (account?.access_token) {
        const me = await fetchMe(account.access_token);
        const local = await upsertUser(me);
        token.osuUserId = me.id;
        token.userId = local.id;
        token.osuAccessToken = account.access_token;
        token.osuRefreshToken = account.refresh_token;
        token.osuExpiresAt = account.expires_at;
        token.picture = me.avatar_url;
        token.name = me.username;
      } else if (token.userId) {
        // Ends the session on every device once the account is deleted.
        const row = await db.query.users.findFirst({
          where: eq(users.id, token.userId),
          columns: { id: true },
        });
        if (!row) return null;
      }
      return token;
    },
    async session({ session, token }) {
      // Read from the database, not the token, so a role change applies at once.
      let held: RoleView[] = [];
      if (token.userId) {
        const row = await db.query.users.findFirst({
          where: eq(users.id, token.userId),
          columns: { roles: true, bannedAt: true },
        });
        if (row && !row.bannedAt && row.roles.length) {
          held = (await getRoles()).filter((r) => row.roles.includes(r.key));
        }
      }

      // Returned as a new object rather than mutated: the callback's session
      // parameter is a union across session strategies, so writing to it is
      // rejected by the type checker.
      return {
        ...session,
        userId: token.userId,
        osuUserId: token.osuUserId,
        roles: held.map((r) => r.key),
        roleNames: held.map((r) => r.name),
        permissions: [...new Set(held.flatMap((r) => r.permissions))],
        osuAccessToken: token.osuAccessToken,
      };
    },
  },
});

/* ------------------------------------------------------------ role guards */

export type CurrentUser = {
  id: number;
  osuUserId: number;
  roles: string[];
  permissions: Permission[];
  name: string | null;
  image: string | null;
};

export async function currentUser(): Promise<CurrentUser | null> {
  const session = await auth();
  if (!session) return null;
  return {
    id: session.userId,
    osuUserId: session.osuUserId,
    roles: session.roles,
    permissions: session.permissions,
    name: session.user?.name ?? null,
    image: session.user?.image ?? null,
  };
}

/** Throws unless the signed in user may do this. Used by every staff action. */
export async function requirePermission(permission: Permission) {
  const user = await currentUser();
  if (!user || !can(user, permission)) throw new Error("You don't have permission to do that");
  return user;
}

/** Throws unless the signed in user holds a staff role, a custom one included. */
export async function requireTeamMember() {
  const user = await currentUser();
  if (!user || !user.roles.length) throw new Error("Staff access required");
  return user;
}

export async function requireAdmin() {
  const user = await currentUser();
  if (!user || !isAdmin(user)) throw new Error("Admin access required");
  return user;
}
