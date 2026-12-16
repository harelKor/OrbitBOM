import "server-only";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";

// The server's errors on record (season readiness, 2026-12-16; audit OPS-3): Next's onRequestError
// (src/instrumentation.ts) writes each one here, the newest KEEP are kept, and /api/cron/health
// fails when ERROR_ALERT_COUNT or more came in the last hour, so the uptime monitor reports it.
// Writes are ingress, not egress (Supabase Free counts egress).

const KEEP = 500;
export const ERROR_ALERT_COUNT = 3;
// A burst (the database down, a crash loop) writes at most this many a minute.
const PER_MINUTE = 30;
let minute = { at: 0, n: 0 };

// Next's own control flow (redirect(), notFound()) isn't an error.
const isControlFlow = (digest: string | undefined) => !!digest && /^(NEXT_|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING)/.test(digest);

// The path without its query (OAuth codes, links) and with the MCP token taken out.
export function safePath(path: string | undefined): string | null {
  if (!path) return null;
  return path.split("?")[0].replace(/^\/api\/mcp\/[^/]+/, "/api/mcp/…").slice(0, 300);
}

export async function recordAppError(e: { message: string; digest?: string; path?: string; method?: string; kind?: string }) {
  if (isControlFlow(e.digest)) return;
  const now = Date.now();
  if (now - minute.at > 60_000) minute = { at: now, n: 0 };
  if (++minute.n > PER_MINUTE) return;
  try {
    await db.insert(schema.appErrors).values({ message: e.message.slice(0, 2000), digest: e.digest?.slice(0, 100) ?? null, path: safePath(e.path), method: e.method?.slice(0, 10) ?? null, kind: e.kind?.slice(0, 20) ?? null });
    await db.execute(sql`delete from app_errors where id in (select id from app_errors order by at desc offset ${KEEP})`);
  } catch (err) {
    // Nothing more to do: the log line below still has it.
    console.error("app_errors: couldn't record an error", err instanceof Error ? err.message : err);
  }
}

// How many errors came in the last hour (the health check).
export async function errorsLastHour(): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(sql`select count(*)::int as n from app_errors where at > now() - interval '1 hour'`);
  return Number(rows[0]?.n ?? 0);
}
