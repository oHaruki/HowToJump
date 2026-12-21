import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLog, deletedScores, entries, scores, suggestionBatches, suggestions, users,
} from "@/lib/schema";

export type DeleteResult = "deleted" | "missing" | "banned" | "mismatch";

/**
 * Deletes a player and everything tied to them. Maps they judged or suggested
 * and staff log lines stay, without their name. `username` must match theirs.
 */
export async function deletePlayer(userId: number, username: string): Promise<DeleteResult> {
  return db.transaction(async (tx) => {
    const [me] = await tx
      .select({ username: users.username, bannedAt: users.bannedAt })
      .from(users)
      .where(eq(users.id, userId))
      .for("update");
    if (!me) return "missing";
    if (me.bannedAt) return "banned";
    if (me.username.toLowerCase() !== username.trim().toLowerCase()) return "mismatch";

    await tx.update(entries).set({ judgedById: null, judgedByName: null }).where(eq(entries.judgedById, userId));
    await tx.update(suggestionBatches).set({ createdById: null }).where(eq(suggestionBatches.createdById, userId));
    await tx.update(suggestions).set({ submittedById: null }).where(eq(suggestions.submittedById, userId));
    await tx.update(suggestions).set({ reviewerId: null }).where(eq(suggestions.reviewerId, userId));
    await tx.update(scores).set({ hiddenById: null }).where(eq(scores.hiddenById, userId));
    await tx.update(deletedScores).set({ deletedById: null }).where(eq(deletedScores.deletedById, userId));
    await tx.update(auditLog).set({ actorId: null, actorName: null }).where(eq(auditLog.actorId, userId));
    await tx
      .update(auditLog)
      .set({ entityId: null, detail: null })
      .where(and(eq(auditLog.entityType, "user"), eq(auditLog.entityId, userId)));

    // Plays, levels, points, votes and rivals go with the row.
    await tx.delete(users).where(eq(users.id, userId));
    return "deleted";
  });
}
