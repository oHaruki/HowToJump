"use server";

import { revalidatePath } from "next/cache";
import { auth, signOut } from "@/lib/auth";
import { deletePlayer } from "@/lib/account";

/** Deletes the signed in player's account, then signs them out. */
export async function deleteAccount(username: string): Promise<{ error: string }> {
  const session = await auth();
  if (!session?.userId) return { error: "Sign in first." };
  const result = await deletePlayer(session.userId, String(username));
  if (result === "mismatch") return { error: "That isn't your username." };
  if (result === "banned") return { error: "This account is banned. Contact us to have it deleted." };
  revalidatePath("/", "layout");
  await signOut({ redirectTo: "/" });
  return { error: "" };
}
