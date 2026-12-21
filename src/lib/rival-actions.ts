"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull, lt, or, sql as raw } from "drizzle-orm";
import { db } from "@/lib/db";
import { rivals, users } from "@/lib/schema";
import { auth } from "@/lib/auth";
import { MAX_RIVALS } from "@/lib/rivals";

type Result = { error?: string };

async function add(userId: number, rival: { id: number; username: string } | undefined, name: string): Promise<Result> {
  if (!rival) return { error: "Nobody called " + name + " is on the site." };
  if (rival.id === userId) return { error: "That's you." };
  const error = await db.transaction(async (tx) => {
    // Locks the player, so two adds at once can't go past the limit.
    await tx.execute(raw`select id from users where id = ${userId} for update`);
    const mine = await tx.select({ id: rivals.rivalId }).from(rivals).where(eq(rivals.userId, userId));
    if (mine.some((r) => r.id === rival.id)) return rival.username + " is already your rival.";
    if (mine.length >= MAX_RIVALS) return "You can have " + MAX_RIVALS + " rivals. Remove one first.";
    await tx.insert(rivals).values({ userId, rivalId: rival.id });
    return null;
  });
  if (error) return { error };
  revalidatePath("/rivals", "layout");
  return {};
}

/** Adds a rival by username, whatever its capitals. */
export async function addRivalByName(input: string): Promise<Result> {
  const session = await auth();
  if (!session?.userId) return { error: "Sign in first." };
  const name = String(input).trim().slice(0, 64);
  if (!name) return { error: "Type a player's name." };
  const [rival] = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(and(raw`lower(${users.username}) = lower(${name})`, isNull(users.bannedAt)))
    .limit(1);
  return add(session.userId, rival, name);
}

/** Adds or removes a rival by osu! user ID. */
export async function setRival(osuUserId: number, on: boolean): Promise<Result> {
  const session = await auth();
  if (!session?.userId) return { error: "Sign in first." };
  if (!Number.isSafeInteger(osuUserId)) return { error: "No such player." };
  const [rival] = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(and(eq(users.osuUserId, osuUserId), on ? isNull(users.bannedAt) : undefined));
  if (on) return add(session.userId, rival, "that");
  if (rival) {
    await db.delete(rivals).where(and(eq(rivals.userId, session.userId), eq(rivals.rivalId, rival.id)));
    revalidatePath("/rivals", "layout");
  }
  return {};
}

/** Records that the player saw the rivals page as it was drawn at `renderedAt`. */
export async function markRivalsSeen(renderedAt: string): Promise<void> {
  const session = await auth();
  if (!session?.userId) return;
  const at = new Date(renderedAt);
  if (Number.isNaN(at.getTime()) || at > new Date()) return;
  await db
    .update(users)
    .set({ rivalsSeenAt: at })
    .where(and(eq(users.id, session.userId), or(isNull(users.rivalsSeenAt), lt(users.rivalsSeenAt, at))));
}
