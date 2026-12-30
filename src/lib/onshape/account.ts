import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { cache } from "react";
import type { Mode } from "@/components/shell/mode";
import { db, schema } from "@/db";
import { chooseAccount } from "./accountRule";

// Whose Onshape account an action runs on: the member's own, or for a member with none, the account
// of an admin who lets the others use theirs (Profile → Onshape). The Build Team doesn't connect
// Onshape and can't open the documents there (Harel, 2026-12-29).
// Only for members who can work (the Build and CAD Teams, admins), and only for reading parts we
// already have (shapes, files, flat patterns, drawings) and for a batch's layout in Onshape.
// Update BOM / CAD, renames, inserts and links take the member's own account.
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

// `mode` is the member's effective mode: only a mode that can work gets the shared account
// (accountRule.ts). `get`: a GET route, which for a member who can't work serves stored files only.
// An account with onshapeConnected false makes the callers serve what's kept or say "connect Onshape".
export async function onshapeAccount(member: OnshapeAccount, mode: Mode, opts: { get?: boolean } = {}): Promise<OnshapeAccount> {
  const choice = chooseAccount(member, mode, { get: opts.get, shareable: true });
  if (choice === "own") return { id: member.id, onshapeConnected: true };
  const shared = choice === "shared" ? await sharedOnshape() : null;
  return shared ? { id: shared.id, onshapeConnected: true } : { id: member.id, onshapeConnected: false };
}
