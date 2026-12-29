import "server-only";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";

// What one member may upload in a day (UTC), so a stuck retry or a script can't fill the 10 GB of
// free storage. Far above a day's G-code and snips. Counted in KB beside the other
// daily counts (api_usage), so a restart doesn't reset it.
export const UPLOAD_A_DAY = 1024 ** 3;
export const UPLOAD_CAP_REACHED = "You've uploaded 1 GB today, the most one member can. Go on tomorrow.";

// What a photo counts as: the size its page says, or half a MB from a page opened before it said one.
export const photoBytes = (size: unknown): number => (typeof size === "number" && size > 0 ? size : 512 * 1024);

// Counts an upload of `bytes`: false, and nothing counted, when it would pass the day's cap. One
// statement, so two at once can't both take the last of it.
export async function takeUpload(memberId: string, bytes: number): Promise<boolean> {
  const { apiUsage } = schema;
  const cap = UPLOAD_A_DAY / 1024;
  if (!Number.isFinite(bytes) || bytes < 0) return false;
  const kb = Math.ceil(bytes / 1024);
  if (kb > cap) return false;
  const rows = await db
    .insert(apiUsage)
    .values({ day: new Date().toISOString().slice(0, 10), service: `upload:${memberId}`, calls: kb })
    .onConflictDoUpdate({
      target: [apiUsage.day, apiUsage.service],
      set: { calls: sql`${apiUsage.calls} + ${kb}` },
      setWhere: sql`${apiUsage.calls} + ${kb} <= ${cap}`,
    })
    .returning({ kb: apiUsage.calls });
  return rows.length > 0;
}
