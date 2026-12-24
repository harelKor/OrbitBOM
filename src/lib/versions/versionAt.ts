import "server-only";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { VersionRef } from "@/db/schema";
import type { OnshapeClient } from "@/lib/onshape/client";
import { addKeptVersion } from "./docVersions";

const { onshapeCache, systemVersions } = schema;

// The version of document `did` a BOM version was read at, or made at its release: `vid` is the CAD
// document's when a Manufacture document inserts it; `sources` names each.
export const versionOf = (ref: VersionRef | null | undefined, did: string): string | null => ref?.sources?.[did]?.versionId ?? (ref?.did === did ? (ref.vid ?? null) : null);

// The Onshape version sitting at one exact state (microversion) of a document. Onshape places parts
// of another document only from a version and answers 400 for a microversion, while a released part
// is kept at a microversion. In order: the version Update BOM made at that state (no call), one
// found or made here before (no call), one in the document's list (1 call), else a new version
// there named `name` (1 more).
export async function versionAt(client: OnshapeClient, did: string, mv: string, wid: string, name: string): Promise<string> {
  const [bom] = await db
    .select({ ref: systemVersions.onshapeRef })
    .from(systemVersions)
    .where(and(sql`${systemVersions.onshapeRef}->>'did' = ${did}`, sql`${systemVersions.onshapeRef}->>'mv' = ${mv}`, isNotNull(sql`${systemVersions.onshapeRef}->>'vid'`)))
    .limit(1);
  const known = versionOf(bom?.ref, did);
  if (known) return known;

  const key = `version-at:${did}:${mv}`;
  const [kept] = await db.select({ payload: onshapeCache.payload }).from(onshapeCache).where(eq(onshapeCache.key, key));
  if (kept) return (kept.payload as { id: string }).id;

  const list = await client.json<{ id: string; microversion?: string }[]>(`documents/d/${did}/versions`);
  let id = list.find((v) => v.microversion === mv)?.id;
  if (!id) {
    const made = await client.json<{ id: string; name?: string; createdAt?: string }>(`documents/d/${did}/versions`, {
      method: "POST",
      body: JSON.stringify({ documentId: did, workspaceId: wid, microversionId: mv, name }),
    });
    id = made.id;
    await addKeptVersion(did, { ...made, name: made.name ?? name }, wid);
  }
  const payload = { id };
  await db.insert(onshapeCache).values({ key, payload }).onConflictDoUpdate({ target: onshapeCache.key, set: { payload } });
  return id;
}
