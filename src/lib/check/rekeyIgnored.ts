import "server-only";
import { eq } from "drizzle-orm";
import type { db } from "@/db";
import { designCheckIgnores } from "@/db/schema";
import { rekeyPair } from "./types";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Overlaps and findings marked fine on the CAD page follow their parts to their new Onshape ids. The old pair stays when it's a part
// another system may still have: an extra one marks nothing.
export async function rekeyIgnored(tx: Tx, robotId: string, moved: ReadonlyMap<string, string>) {
  const rows = await tx.select().from(designCheckIgnores).where(eq(designCheckIgnores.robotId, robotId));
  const next = rows.flatMap((r) => {
    const pair = rekeyPair(r.pair, moved);
    return pair === r.pair ? [] : [{ ...r, pair }];
  });
  if (next.length) await tx.insert(designCheckIgnores).values(next).onConflictDoNothing();
}
