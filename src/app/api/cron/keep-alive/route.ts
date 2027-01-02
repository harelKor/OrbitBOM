import { lt, sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, schema } from "@/db";
import { wakeSupabase } from "@/db/home";
import { cronAllowed } from "@/lib/cron";
import { saveNightlyBackup } from "@/lib/storage/backup";
import { cleanUpStorage, recountStorage } from "@/lib/storage/usage";
import { sweepStrayUploads } from "@/lib/storage/sweep";
import { purgeTrash } from "@/lib/trash";
import { suggestLetterBumps } from "@/lib/naming/bump";
import { pruneOnshapeCache } from "@/lib/onshape/cachePrune";
import { repaintFiles } from "@/lib/model/repaint";
import { pruneVisits } from "@/lib/data/activity";
import { pruneScans } from "@/lib/data/scans";
import { pushDaily } from "@/lib/push/events";

export const maxDuration = 300;

// Daily, from the server's orbitparts-keep-alive timer (deploy/setup.sh). Supabase pauses a free project after 7 days without
// activity; one query a day keeps it awake (its own query once the data is on our server,
// src/db/home.ts). It also recounts R2 storage and, above the clean-up
// line, frees space (src/config/storage.ts), and forgets Recent actions members closed more than
// two weeks ago (the list only shows the last 7 days), sync log rows older than two weeks,
// Recently deleted entries older than 30 days (with their files) and Onshape answers about old
// Part Studio revisions (90 days, lib/onshape/cachePrune.ts), suggests Robot A's letter bumps and
// sends the day's notifications (overdue lends, Onshape year), and deletes browser uploads a day old that
// nothing points at (lib/storage/sweep.ts). First it saves the nightly backup of the
// BOM and inventory to R2 (src/lib/storage/backup.ts). Any step that fails makes the answer a
// 500, so the timer's curl -f fails and `systemctl --failed` shows it; the others still run.
const failed = (err: unknown) => ({ error: err instanceof Error ? err.message : String(err) });

export async function GET(request: NextRequest) {
  if (!cronAllowed(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const {
    rows: [row],
  } = await db.execute<{ members: number }>(sql`select count(*)::int as members from members`);
  const backup = await saveNightlyBackup().catch(failed);
  // Before the recount, so what it frees isn't counted.
  const uploadsSwept = await sweepStrayUploads().catch(failed);
  const storage = await recountStorage()
    .then(async (count) => ({ ...count, cleanUp: await cleanUpStorage() }))
    .catch(failed);
  const dismissed = await db
    .delete(schema.dismissedActions)
    .where(lt(schema.dismissedActions.at, sql`now() - interval '14 days'`))
    .then((r) => r.rowCount ?? 0)
    .catch(failed);
  // The background refresh prunes the sync log too, but nothing schedules it at the moment.
  const syncJobs = await db
    .delete(schema.syncJobs)
    .where(lt(schema.syncJobs.startedAt, sql`now() - interval '14 days'`))
    .then((r) => r.rowCount ?? 0)
    .catch(failed);
  const trashPurged = await purgeTrash().catch(failed);
  const onshapeCachePruned = await pruneOnshapeCache().catch(failed);
  // The owner's Activity page keeps page visits 30 days (Harel, 2026-12-31).
  const visitsPruned = await pruneVisits().catch(failed);
  // Scans kept to see how often Scan is right, with their photos (Harel, 2026-12-31).
  const scansPruned = await pruneScans().catch(failed);
  // Robot A parts changed since Robot B made them (plan/part-naming.md): Robot B parts made since
  // Robot A's last commit are caught here. A few small reads, no Onshape calls.
  const letterBumps = await suggestLetterBumps().catch(failed);
  // Web Push (plan/web-push.md): lends past their return date, the Onshape year running low, and
  // forgetting sent keys older than 60 days.
  const push = await pushDaily().catch(failed);
  // Older 3D files learn their painted faces, once (Harel, 2027-01-02).
  const repainted = await repaintFiles(Date.now() + 120_000).catch(failed);
  const supabase = await wakeSupabase().catch(failed);
  const steps = { supabase, backup, uploadsSwept, storage, dismissedPruned: dismissed, syncJobsPruned: syncJobs, trashPurged, onshapeCachePruned, visitsPruned, scansPruned, letterBumps, push, repainted };
  const errors = Object.entries(steps).filter(([, v]) => !!v && typeof v === "object" && "error" in v).map(([k]) => k);
  if (errors.length) console.error("keep-alive: failed steps", errors.join(", "), JSON.stringify(steps));
  return NextResponse.json(
    { ok: !errors.length, failed: errors, members: row?.members ?? 0, ...steps, at: new Date().toISOString() },
    { status: errors.length ? 500 : 200 },
  );
}
