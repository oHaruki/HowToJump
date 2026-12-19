"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql as raw } from "drizzle-orm";
import { db } from "@/lib/db";
import { pointEntries, users } from "@/lib/schema";
import { auth } from "@/lib/auth";
import {
  ONE_COLOUR, ROLL_PRICE, TWO_COLOUR, cleanLook, coloursFor, itemById, topColours, type Look,
} from "@/lib/cosmetics";
import { mainTierOf, unlocksOf } from "@/lib/wallet";

type Result = { error?: string };

const newSeed = () => 1 + Math.floor(Math.random() * 2_000_000_000);

async function signedIn(): Promise<number | null> {
  const session = await auth();
  return session?.userId ?? null;
}

/** Puts an item on, filling in the colours and pattern it needs. */
function wear(look: Look, id: string, mainTier: number | null): Look {
  const item = itemById(id)!;
  const next: Look = { ...look, [item.slot]: id };
  const mine = new Set(coloursFor(mainTier).map((c) => c.hex));
  const [a, b] = topColours(mainTier);
  if (item.slot === "name" && (ONE_COLOUR.has(id) || id === TWO_COLOUR)) {
    if (!next.c1 || !mine.has(next.c1)) next.c1 = a;
    if (!next.c2 || !mine.has(next.c2)) next.c2 = b;
  }
  if (item.slot === "banner") {
    if (!next.b1 || !mine.has(next.b1)) next.b1 = a;
    if (!next.b2 || !mine.has(next.b2)) next.b2 = b;
    if (!next.seed) next.seed = newSeed();
  }
  return next;
}

async function saveLook(userId: number, look: Look) {
  await db.update(users).set({ look, updatedAt: new Date() }).where(eq(users.id, userId));
  revalidatePath("/", "layout");
}

/** Buys an item with points and puts it on. */
export async function buyItem(id: string): Promise<Result> {
  const userId = await signedIn();
  if (!userId) return { error: "Sign in first." };
  const item = itemById(String(id));
  if (!item || item.earned) return { error: "That item can't be bought." };
  const mainTier = await mainTierOf(userId);

  const error = await db.transaction(async (tx) => {
    // Locks the player, so two buys at once can't both spend the same points.
    const [me] = await tx.execute<{ look: unknown }>(raw`select look from users where id = ${userId} for update`);
    const [owned] = await tx
      .select({ id: pointEntries.id })
      .from(pointEntries)
      .where(and(eq(pointEntries.userId, userId), eq(pointEntries.key, "buy:" + item.id)));
    if (!owned) {
      const [{ n }] = await tx
        .select({ n: raw<number>`coalesce(sum(${pointEntries.amount}), 0)::int` })
        .from(pointEntries)
        .where(eq(pointEntries.userId, userId));
      if (n < item.price) return "You need " + (item.price - n).toLocaleString("en") + " more points.";
      await tx.insert(pointEntries).values({ userId, key: "buy:" + item.id, amount: -item.price });
    }
    await tx
      .update(users)
      .set({ look: wear(cleanLook(me?.look), item.id, mainTier), updatedAt: new Date() })
      .where(eq(users.id, userId));
    return null;
  });
  if (error) return { error };
  revalidatePath("/", "layout");
  return {};
}

/** Puts on an item the player owns or has earned. */
export async function equipItem(id: string): Promise<Result> {
  const userId = await signedIn();
  if (!userId) return { error: "Sign in first." };
  const item = itemById(String(id));
  if (!item) return { error: "No such item." };
  const mainTier = await mainTierOf(userId);

  if (item.earned) {
    const unlocks = await unlocksOf(userId, mainTier);
    if (!unlocks[item.earned]) return { error: "You haven't earned that yet." };
  } else {
    const [owned] = await db
      .select({ id: pointEntries.id })
      .from(pointEntries)
      .where(and(eq(pointEntries.userId, userId), eq(pointEntries.key, "buy:" + item.id)));
    if (!owned) return { error: "Buy it first." };
  }
  const [me] = await db.select({ look: users.look }).from(users).where(eq(users.id, userId));
  await saveLook(userId, wear(cleanLook(me?.look), item.id, mainTier));
  return {};
}

/** Takes off whatever is in a slot. */
export async function takeOff(slot: string): Promise<Result> {
  const userId = await signedIn();
  if (!userId) return { error: "Sign in first." };
  if (!["name", "font", "banner", "effect", "flair"].includes(slot)) return { error: "No such slot." };
  const [me] = await db.select({ look: users.look }).from(users).where(eq(users.id, userId));
  const look = cleanLook(me?.look);
  delete look[slot as keyof Look];
  await saveLook(userId, look);
  return {};
}

/** Sets the name's or the banner's two colours, from the packs the player has reached. */
export async function setColours(part: "name" | "banner", first: string, second: string): Promise<Result> {
  const userId = await signedIn();
  if (!userId) return { error: "Sign in first." };
  const mine = new Set(coloursFor(await mainTierOf(userId)).map((c) => c.hex));
  const a = String(first).toLowerCase(), b = String(second).toLowerCase();
  if (!mine.has(a) || !mine.has(b)) return { error: "Pick colours from packs you've reached." };
  const [me] = await db.select({ look: users.look }).from(users).where(eq(users.id, userId));
  const look = cleanLook(me?.look);
  if (part === "name") Object.assign(look, { c1: a, c2: b });
  else Object.assign(look, { b1: a, b2: b });
  await saveLook(userId, look);
  return {};
}

/** Draws the banner again from a new seed, for a few points. */
export async function rollBanner(): Promise<Result> {
  const userId = await signedIn();
  if (!userId) return { error: "Sign in first." };

  const error = await db.transaction(async (tx) => {
    const [me] = await tx.execute<{ look: unknown }>(raw`select look from users where id = ${userId} for update`);
    const look = cleanLook(me?.look);
    if (!look.banner) return "Put a banner on first.";
    const [{ n }] = await tx
      .select({ n: raw<number>`coalesce(sum(${pointEntries.amount}), 0)::int` })
      .from(pointEntries)
      .where(eq(pointEntries.userId, userId));
    if (n < ROLL_PRICE) return "A new pattern costs " + ROLL_PRICE + " points.";
    await tx.insert(pointEntries).values({ userId, key: "roll:" + Date.now(), amount: -ROLL_PRICE });
    await tx
      .update(users)
      .set({ look: { ...look, seed: newSeed() }, updatedAt: new Date() })
      .where(eq(users.id, userId));
    return null;
  });
  if (error) return { error };
  revalidatePath("/", "layout");
  return {};
}
