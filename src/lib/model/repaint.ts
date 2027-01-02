import "server-only";
import { promisify } from "node:util";
import { gunzip as gunzipCb, gzip as gzipCb } from "node:zlib";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { sharedOnshape } from "@/lib/onshape/account";
import { isNoAnswer, logCalls, moreAllowedToday, onshapeClient } from "@/lib/onshape/client";
import { cachedPayloads, keepPayload } from "@/lib/onshape/studioRevs";
import { getObject, putObject, storageConfigured } from "@/lib/storage/r2";
import { studioMeshes, type Job } from "./build";
import { decodeMeshes, encodeMeshes, takePaint } from "./mesh";

// The Part Studio files kept before 2027-01-02 hold one colour per part, so a part with a painted face (a roller's
// dark sleeve) showed in the part's own colour. Each file a robot's current 3D is drawn from is read once more
// (1 call each; Harel, 2027-01-02) and learns its painted faces. Its shapes stay byte for byte
// as they were, so pictures, drawings, comments and versions don't notice. Run by keep-alive; once every file was
// looked at it does nothing.
const gunzip = promisify(gunzipCb);
const gzip = promisify(gzipCb);
const DONE = "mesh-paint"; // onshape_cache: { done: file keys looked at }

type Row = { base: string; job: Job; old: boolean };

export async function repaintFiles(deadline: number): Promise<{ left: number; read: number; painted: number; skipped: number; stopped?: string } | null> {
  if (!storageConfigured()) return null;
  const { rows } = await db.execute<Row>(sql`
    select distinct on (j ->> 'key') coalesce('https://' || substring(s.url from 'https://([^/]+)/'), 'https://cad.onshape.com') as base, j as job, coalesce(r.folder, '') = 'old' as old
    from onshape_cache c
    join robots r on r.id::text = split_part(c.key, ':', 2)
    cross join lateral jsonb_each(c.payload -> 'plans') p
    cross join lateral jsonb_array_elements(p.value -> 'jobs') j
    left join lateral (select assembly_url as url from systems where robot_id = r.id and assembly_url is not null limit 1) s on true
    where c.key like 'robot-model:%' and jsonb_typeof(c.payload -> 'plans') = 'object' and j ->> 'key' like 'models/studios/%'
    order by j ->> 'key', coalesce(r.folder, '') = 'old'`);
  const done = new Set((await cachedPayloads<{ done: string[] }>([DONE])).get(DONE)?.done ?? []);
  const queue = rows.filter((r) => !done.has(r.job.key)).sort((a, b) => Number(a.old) - Number(b.old)); // the robots in use first
  if (!queue.length) return { left: 0, read: 0, painted: 0, skipped: 0 };
  const account = await sharedOnshape();
  if (!account) return { left: queue.length, read: 0, painted: 0, skipped: 0, stopped: "No admin shares their Onshape account" };

  // A few a day by itself; all of it on a day an admin pressed "Allow 300 more today" (Profile).
  const background = !(await moreAllowedToday());
  const clients = new Map([...new Set(queue.map((r) => r.base))].map((base) => [base, onshapeClient(account.id, base, { background, flow: "3d-paint" })]));
  const count = { read: 0, painted: 0, skipped: 0 };
  let stopped: string | undefined;
  const one = async ({ base, job }: Row) => {
    const file = await getObject(job.key);
    if (!file) return; // never exported, or cleaned up: the next build reads it, paint and all
    const kept = decodeMeshes(new Uint8Array(await gunzip(new Uint8Array(await file.arrayBuffer()))).buffer);
    const config = job.configuration ? `&configuration=${encodeURIComponent(job.configuration)}` : "";
    const fresh = await studioMeshes(clients.get(base)!, job.path, `${config}${job.linkDid ? `&linkDocumentId=${job.linkDid}` : ""}`, job.state ?? null);
    count.read++;
    const painted = takePaint(kept, fresh);
    if (!painted) return;
    await putObject(job.key, await gzip(encodeMeshes(kept)), "application/gzip");
    count.painted += painted;
  };
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      if (stopped || Date.now() > deadline) return void queue.unshift(row);
      try {
        await one(row);
      } catch (err) {
        // A limit or an outage: the rest waits for tomorrow. Anything else is this file's own (a document that's
        // gone): it stays in one colour.
        if (isNoAnswer(err)) {
          stopped ??= err instanceof Error ? err.message : String(err);
          return void queue.unshift(row);
        }
        count.skipped++;
        console.warn("Painted faces: a file couldn't be read again", row.job.key, err instanceof Error ? err.message : err);
      }
      done.add(row.job.key);
    }
  };
  try {
    await Promise.all(Array.from({ length: 4 }, worker));
  } finally {
    if (count.read || count.skipped) await keepPayload(DONE, { done: [...done] });
    for (const c of clients.values()) logCalls("3d-paint", c);
  }
  return { left: queue.length, ...count, ...(stopped && { stopped }) };
}
