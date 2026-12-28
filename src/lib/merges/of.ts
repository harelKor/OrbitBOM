import "server-only";
import { inArray } from "drizzle-orm";
import { db, schema } from "@/db";

const { mergeMembers } = schema;

// The merge each of these parts is in, for those in one.
export async function mergesOfParts(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await db.select({ partId: mergeMembers.partId, mergeId: mergeMembers.mergeId }).from(mergeMembers).where(inArray(mergeMembers.partId, ids));
  return new Map(rows.map((r) => [r.partId, r.mergeId]));
}
