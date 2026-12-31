import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { sumUp, type NewScan, type ScanPicked, type ScanRead, type ScanSum, type ScanWay } from "@/lib/scan/record";
import { deleteObject, imageUrl, putObject, storageConfigured } from "@/lib/storage/r2";

// Every scan is kept for a while with its photo (lib/scan/record.ts), so how often Scan is right can be read off
// instead of guessed. About 80 KB a scan: the newest thousand are under 100 MB of the free storage.

const { scans, members, inventoryItems, parts } = schema;
const KEPT_DAYS = 90;
const MOST_KEPT = 1000;
const PHOTOS = "scans/";

export async function saveScan(scan: NewScan, memberId: string): Promise<string> {
  const id = randomUUID();
  let photoKey: string | null = null;
  if (scan.photo && storageConfigured()) {
    const bytes = Buffer.from(scan.photo, "base64");
    // Only a JPEG: what's stored is shown on a page.
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      const key = `${PHOTOS}${id}.jpg`;
      photoKey = await putObject(key, new Uint8Array(bytes), "image/jpeg").then(() => key, () => null);
    }
  }
  await db.insert(scans).values({ id, memberId, way: scan.way, read: scan.read, offered: scan.offered, photoKey });
  return id;
}

// What was pressed; the last one counts. Only by whoever scanned it.
export async function pickScan(id: string, picked: ScanPicked, memberId: string): Promise<boolean> {
  const done = await db
    .update(scans)
    .set({ picked })
    .where(and(eq(scans.id, id), eq(scans.memberId, memberId)))
    .returning({ id: scans.id });
  return done.length > 0;
}

export type ScanRow = { id: string; at: Date; by: string | null; way: ScanWay; read: ScanRead; photoUrl: string | null; offered: string[]; picked: string | null; none: boolean };
const SHOWN = 40;
const OFFERS_SHOWN = 4;

// The last scans with the names of what was offered and picked, and how often each way was right.
export async function listScans(): Promise<{ sums: ScanSum[]; rows: ScanRow[] }> {
  const all = await db.select({ way: scans.way, offered: scans.offered, picked: scans.picked }).from(scans);
  const last = await db
    .select({ scan: scans, by: members.name })
    .from(scans)
    .leftJoin(members, eq(members.id, scans.memberId))
    .orderBy(desc(scans.createdAt))
    .limit(SHOWN);
  const ids = (of: "item" | "part") => [...new Set(last.flatMap(({ scan }) => [...scan.offered.slice(0, OFFERS_SHOWN), scan.picked ?? {}].flatMap((o) => o[of] ?? [])))];
  const [items, made] = [ids("item"), ids("part")];
  const names = new Map<string, string>();
  if (items.length) for (const r of await db.select({ id: inventoryItems.id, name: inventoryItems.name }).from(inventoryItems).where(inArray(inventoryItems.id, items))) names.set(r.id, r.name);
  if (made.length) for (const r of await db.select({ id: parts.id, name: sql<string>`coalesce(${parts.displayName}, ${parts.onshapeName}, '')` }).from(parts).where(inArray(parts.id, made))) names.set(r.id, r.name);
  const nameOf = (o: { item?: string; part?: string }) => names.get(o.item ?? o.part ?? "") ?? "";
  return {
    sums: sumUp(all),
    rows: await Promise.all(
      last.map(async ({ scan, by }) => ({
        id: scan.id,
        at: scan.createdAt,
        by,
        way: scan.way,
        read: scan.read,
        photoUrl: scan.photoKey ? await imageUrl(scan.photoKey) : null,
        offered: scan.offered.slice(0, OFFERS_SHOWN).map(nameOf).filter(Boolean),
        picked: (scan.picked && nameOf(scan.picked)) || null,
        none: !!scan.picked?.none,
      })),
    ),
  };
}

// Daily, from keep-alive: the old ones go with their photos.
export async function pruneScans(): Promise<number> {
  const old = await db
    .select({ id: scans.id, key: scans.photoKey })
    .from(scans)
    .where(sql`${scans.createdAt} < now() - make_interval(days => ${KEPT_DAYS}) or ${scans.id} in (select id from scans order by created_at desc offset ${MOST_KEPT})`)
    .limit(500);
  if (!old.length) return 0;
  if (storageConfigured()) for (const { key } of old) if (key) await deleteObject(key);
  await db.delete(scans).where(inArray(scans.id, old.map((r) => r.id)));
  return old.length;
}
