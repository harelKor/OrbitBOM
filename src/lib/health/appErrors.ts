import "server-only";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { isRefusedDigest } from "@/lib/refused";

// The server's errors on record (season readiness, 2026-12-16; audit OPS-3): Next's onRequestError
// (src/instrumentation.ts) writes each one here, the newest KEEP are kept, and /api/cron/health
// fails when ERROR_ALERT_COUNT or more came in the last hour, so the uptime monitor reports it.
// Two more ways in: `reportError` for errors the code catches itself, and `recordBrowserError` for
// crashes in a member's browser, which are kept to look at but never raise the alarm.
// Writes are ingress, not egress (Supabase Free counts egress).

const KEEP = 500;
// Browser crashes have their own room, so they can't push the server's errors out.
const KEEP_BROWSER = 200;
const BROWSER = "browser";
export const ERROR_ALERT_COUNT = 3;
// A burst (the database down, a crash loop) writes at most this many a minute.
const PER_MINUTE = 30;
let minute = { at: 0, n: 0 };
// The same error in the same place is written this many times an hour: enough to raise the alarm, and
// a page that fails on every try doesn't fill the table with itself.
const SAME_PER_HOUR = 5;
const HOUR = 3_600_000;
let seen = { at: 0, counts: new Map<string, number>() };
function tooMany(key: string): boolean {
  const now = Date.now();
  if (now - seen.at > HOUR) seen = { at: now, counts: new Map() };
  const n = (seen.counts.get(key) ?? 0) + 1;
  if (seen.counts.size < 1000 || seen.counts.has(key)) seen.counts.set(key, n);
  return n > SAME_PER_HOUR;
}

// Next's own control flow (redirect(), notFound()) isn't an error.
const isControlFlow = (digest: string | undefined) => !!digest && /^(NEXT_|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING)/.test(digest);

// The path without its query (OAuth codes, links) and with the MCP and invite tokens taken out.
export function safePath(path: string | undefined): string | null {
  if (!path) return null;
  return path.split("?")[0].replace(/^\/api\/mcp\/[^/]+/, "/api/mcp/…").replace(/^\/invite\/[^/]+/, "/invite/…").slice(0, 300);
}

// What an error says, for the log. A failed query names its reason (the database's own words) and leaves
// out the values it was given: they can be a member's.
export function errorText(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const why = err.cause instanceof Error ? ` (${err.cause.message})` : "";
  return `${err.name}: ${err.message.replace(/\nparams:[\s\S]*$/, "").slice(0, 1500)}${why}`;
}

type AppError = { message: string; digest?: string; path?: string; method?: string; kind?: string };

export async function recordAppError(e: AppError) {
  // A refused action is an answer to the member, not a fault.
  if (isControlFlow(e.digest) || isRefusedDigest(e.digest)) return;
  if (tooMany(`${e.kind === BROWSER}|${safePath(e.path)}|${e.message}`)) return;
  if (e.kind !== BROWSER) {
    const now = Date.now();
    if (now - minute.at > 60_000) minute = { at: now, n: 0 };
    if (++minute.n > PER_MINUTE) return;
  }
  const mine = e.kind === BROWSER ? sql`kind = ${BROWSER}` : sql`kind is distinct from ${BROWSER}`;
  try {
    await db.insert(schema.appErrors).values({ message: e.message.slice(0, 2000), digest: e.digest?.slice(0, 100) ?? null, path: safePath(e.path), method: e.method?.slice(0, 10) ?? null, kind: e.kind?.slice(0, 20) ?? null });
    await db.execute(sql`delete from app_errors where id in (select id from app_errors where ${mine} order by at desc offset ${e.kind === BROWSER ? KEEP_BROWSER : KEEP})`);
  } catch (err) {
    // Nothing more to do: the log line below still has it.
    console.error("app_errors: couldn't record an error", err instanceof Error ? err.message : err);
  }
}

// An error the code caught itself (a route that answers "it failed", work after the answer): logged as
// before and kept with the rest. Errors that are an answer to the member (`expected`: Onshape's
// limits, a refused action) are only logged.
export async function reportError(where: string, err: unknown) {
  console.error(where, err);
  if (typeof err === "object" && err !== null && "expected" in err && err.expected === true) return;
  await recordAppError({ message: errorText(err), path: where, kind: "caught" });
}

// Crashes reported by browsers: a few a minute per member and for everyone together, so a page that
// crashes in a loop, or on every phone at once, costs almost nothing.
export const BROWSER_PER_MINUTE = { member: 5, all: 30 };
let browsers = { at: 0, all: 0, by: new Map<string, number>() };
export async function recordBrowserError(memberId: string, e: { message: string; path: string }) {
  const now = Date.now();
  if (now - browsers.at > 60_000) browsers = { at: now, all: 0, by: new Map() };
  const n = (browsers.by.get(memberId) ?? 0) + 1;
  browsers.by.set(memberId, n);
  if (n > BROWSER_PER_MINUTE.member || ++browsers.all > BROWSER_PER_MINUTE.all) return;
  await recordAppError({ message: e.message, path: e.path, kind: BROWSER });
}

// How many errors came in the last hour (the health check), browser crashes not counted: one old phone
// would say the site is down.
export async function errorsLastHour(): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(sql`select count(*)::int as n from app_errors where at > now() - interval '1 hour' and kind is distinct from ${BROWSER}`);
  return Number(rows[0]?.n ?? 0);
}
