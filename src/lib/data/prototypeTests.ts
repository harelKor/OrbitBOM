import "server-only";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { PrototypeTest } from "@/lib/prototypes/tests";
import { imageUrl } from "@/lib/storage/r2";

const { prototypeTests, members } = schema;

// A prototype's tests, newest first (Harel, 2026-12-31).
export async function listPrototypeTests(systemId: string): Promise<PrototypeTest[]> {
  const rows = await db
    .select({ id: prototypeTests.id, question: prototypeTests.question, changed: prototypeTests.changed, result: prototypeTests.result, verdict: prototypeTests.verdict, photoKey: prototypeTests.photoKey, at: prototypeTests.createdAt, by: members.name })
    .from(prototypeTests)
    .leftJoin(members, eq(members.id, prototypeTests.memberId))
    .where(eq(prototypeTests.systemId, systemId))
    .orderBy(desc(prototypeTests.createdAt), desc(prototypeTests.id));
  return Promise.all(rows.map(async (r) => ({ ...r, at: r.at.toISOString(), photoUrl: r.photoKey ? await imageUrl(r.photoKey).catch(() => null) : null })));
}
