import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { deleteObject, listObjects, storageConfigured } from "./r2";
import { strayUploads, UPLOAD_PREFIXES } from "./uploads";

// At most this many deleted a day, so one run stays short; the rest go the next day.
const MOST_A_DAY = 500;

// Daily, from keep-alive: browser uploads that were started but never finished (or whose row went
// without them) are deleted once they're a day old, so they stop counting against R2's free
// storage. Only keys of the upload shapes (uploads.ts), and only those no row holds, Recently
// deleted included (its rows and its files wait for the purge).
// A deleted file can't come back, so it only counts and logs them until the server's .env has
// SWEEP_UPLOADS=delete, set once the logged keys have been looked at (Harel's OK for live deletes).
export async function sweepStrayUploads(now = Date.now()): Promise<{ listed: number; stray: number; deleted: number }> {
  if (!storageConfigured()) return { listed: 0, stray: 0, deleted: 0 };
  const listed = (await Promise.all(UPLOAD_PREFIXES.map((p) => listObjects(p)))).flat();
  const old = strayUploads(listed, new Set(), now).slice(0, MOST_A_DAY);
  if (!old.length) return { listed: listed.length, stray: 0, deleted: 0 };
  const held = new Set(await heldKeys(old));
  const stray = old.filter((key) => !held.has(key));
  if (process.env.SWEEP_UPLOADS !== "delete") {
    if (stray.length) console.log(`uploads sweep (count only): ${stray.length} would go, e.g. ${stray.slice(0, 20).join(" ")}`);
    return { listed: listed.length, stray: stray.length, deleted: 0 };
  }
  for (const key of stray) await deleteObject(key);
  if (stray.length) console.log(`uploads swept: ${stray.length} never finished`);
  return { listed: listed.length, stray: stray.length, deleted: stray.length };
}

// Which of `keys` a row points at: every column an upload's key is saved in, and Recently deleted.
export async function heldKeys(keys: string[]): Promise<string[]> {
  const { rows } = await db.execute<{ k: string }>(sql`
    with trash as materialized (select rows::text as t, file_keys from deleted_records)
    select k from unnest(${sql.param(keys)}::text[]) as k
    where exists (select 1 from part_files where r2_key = k)
       or exists (select 1 from group_files where r2_key = k)
       or exists (select 1 from inventory_items where image_path = k)
       or exists (select 1 from lend_items where image_path = k)
       or exists (select 1 from pit_lines where photo_path = k)
       or exists (select 1 from item_looks where picture = k)
       or exists (select 1 from inventory_categories where image = k)
       or exists (select 1 from inventory_locations where image_key = k)
       or exists (select 1 from robot_issues where k = any(photos))
       or exists (select 1 from qa_checks where photo_key = k)
       or exists (select 1 from parts where note_photo = k)
       or exists (select 1 from members where photo_key = k)
       or exists (select 1 from prototype_tests where photo_key = k)
       or exists (select 1 from robot_wirings where model_key = k)
       or exists (select 1 from print_builds where file_key = k)
       or exists (select 1 from trash where k = any(file_keys) or strpos(t, k) > 0)`);
  return rows.map((r) => r.k);
}
