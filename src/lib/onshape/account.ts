import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { cache } from "react";
import { db, schema } from "@/db";

// Whose Onshape account an action runs on: the member's own, or for a member with none, the account
// of an admin who lets the others use theirs (Profile → Onshape). The Build Team doesn't connect
// Onshape and can't open the documents there (Harel, 2026-12-29).
// Only for reading parts we already have (shapes, files, flat patterns, drawings) and for a batch's
// layout in Onshape. Update BOM / CAD, renames, inserts and links take the member's own account.
// The token stays on the server either way, and the calls count for the team as always.
export type OnshapeAccount = { id: string; onshapeConnected: boolean };

export const sharedOnshape = cache(async (): Promise<{ id: string; name: string } | null> => {
  const { members } = schema;
  const [row] = await db
    .select({ id: members.id, name: members.name })
    .from(members)
    .where(and(eq(members.sharesOnshape, true), eq(members.onshapeConnected, true), eq(members.isAdmin, true)))
    .orderBy(asc(members.createdAt))
    .limit(1);
  return row ?? null;
});

export async function onshapeAccount(member: OnshapeAccount): Promise<OnshapeAccount> {
  if (member.onshapeConnected) return member;
  const shared = await sharedOnshape();
  return shared ? { id: shared.id, onshapeConnected: true } : member;
}
