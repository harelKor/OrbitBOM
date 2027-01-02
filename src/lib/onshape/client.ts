import "server-only";
import { and, eq, gte, lt, sql, sum } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt, encrypt } from "@/lib/crypto";
import { afterResponse } from "@/lib/later";
import { processState } from "@/lib/processState";
import { countFlow } from "./usageBy";
import {
  ALLOW_MORE_CALLS,
  CALLS_BEFORE_COUNTING,
  COUNTING_STARTED,
  YEARLY_CALLS,
  allowanceYearStart,
  dayLimit,
  daysLeftInYear,
  pacedDailyCap,
  yearLimit,
  type CallPriority,
} from "@/config/onshapeBudget";

// Onshape API access on a member's own OAuth connection (plan §4). Tokens never leave the
// server. Every call is counted per account and for the whole team (config/onshapeBudget.ts);
// past the team's budget, calls stop and the app reads from its own data instead.

export const OAUTH_BASE = "https://oauth.onshape.com";
export const STATE_COOKIE = "onshape_oauth_state";

export class OnshapeError extends Error {
  readonly expected = true; // an answer for the member, not a fault of ours (health/appErrors.ts)
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}
export class NotConnectedError extends OnshapeError {
  constructor() {
    super("Connect your Onshape account first (Profile → Connect Onshape).");
  }
}
// The app's own limits. Only the team's exist (TeamBudgetError): a member's limit is the team's.
export class BudgetError extends OnshapeError {}

// The team's own limits (config/onshapeBudget.ts), reached before Onshape's: today's calls for the
// whole team, the year's last calls kept for updates ("protected"), or the whole year's.
export class TeamBudgetError extends BudgetError {
  constructor(what: "day" | "protected" | "year", background: boolean) {
    super(
      what === "year"
        ? "The team has used this year's Onshape calls. Ask an admin before anything else calls Onshape."
        : what === "protected"
          ? background
            ? "The team has used most of this year's Onshape calls, so automatic thumbnails and previews are off. Update BOM still works."
            : "The rest of this year's Onshape calls are kept for Update BOM and Update CAD from 1 March on. Ask an admin if this can't wait."
        : background
          ? "The team's Onshape calls for today are kept for Update BOM, so new thumbnails and previews wait until tomorrow."
          : "The team reached today's Onshape calls (paced so the year's allowance lasts; Update BOM and Update CAD still work). Try again tomorrow, or ask an admin to allow more today on Profile.",
      429,
    );
  }
}

// Onshape answered 429 (too many requests) even after waiting once: its own rate limit, not
// the team's budget, so a minute later it works again.
export class RateLimitError extends OnshapeError {
  constructor(readonly retryAfterSeconds: number | null) {
    super(`Onshape is getting too many requests right now. Try again in ${retryAfterSeconds && retryAfterSeconds > 60 ? `${Math.ceil(retryAfterSeconds / 60)} minutes` : "a minute"}.`, 429);
  }
}

// Onshape couldn't be reached or didn't answer in time (an outage, a slow network).
export class UnreachableError extends OnshapeError {
  constructor() {
    super("Onshape didn't answer. Try again in a minute; if it keeps happening, check status.onshape.com.", 503);
  }
}

// Onshape answers 402 once the OAuth app's yearly API allowance is used up. A private app's calls
// count against the account or company that owns the app, so every member's calls stop together.
export class QuotaError extends OnshapeError {
  constructor() {
    super(
      "Onshape stopped answering: OrbitParts's Onshape app has used up its yearly API allowance. Files already downloaded once still work; updates and new exports wait until the allowance renews or an Onshape admin raises it.",
      402,
    );
  }
}

// After a 402 nothing is sent (or counted) for QUOTA_RETRY_MS: every call would only be refused
// again (audit ONS2-2). Then one goes through to see whether the allowance was raised or renewed.
// In memory: after a restart the first call finds out again, and Onshape doesn't count refused ones.
// One for the process (processState): the pages' and the API routes' copies of this file both stop.
const QUOTA_RETRY_MS = 60 * 60 * 1000;
const quota = processState("onshape:quota", () => ({ refusedAt: null as number | null }));
export const quotaUsedUp = () => quota.refusedAt != null && Date.now() - quota.refusedAt < QUOTA_RETRY_MS;

function rememberQuota() {
  quota.refusedAt = Date.now();
  console.error("onshape answered 402: the yearly API allowance is used up; no calls for an hour");
  afterResponse(tellAdmins).catch((err) => console.error("Onshape 402 notification failed", err));
}

// Admins who take the "Onshape year" notification hear of it at once, again after a week.
async function tellAdmins() {
  const [{ claimKeys }, { sendPush }, { vapidKeys }] = await Promise.all([import("@/lib/push/events"), import("@/lib/push/send"), import("@/lib/push/vapid")]);
  if (!vapidKeys() || !(await claimKeys(["onshape:402"], 7 * 24 * 60 * 60 * 1000)).size) return;
  await sendPush({ kind: "onshape" }, { title: "Onshape stopped answering", body: "The yearly API allowance is used up: updates and exports wait until it renews or is raised", url: "/profile", tag: "onshape" });
}

// The OAuth app's credentials from the server's env, with stray spaces or line breaks from pasting removed.
export const onshapeClientId = () => process.env.ONSHAPE_CLIENT_ID?.trim() ?? "";
const onshapeClientSecret = () => process.env.ONSHAPE_CLIENT_SECRET?.trim() ?? "";

type TokenResponse = { access_token: string; refresh_token: string; expires_in: number };

const TOKEN_MS = 15_000;
const API_MS = 90_000;

// A fetch that turns a network failure or a timeout into UnreachableError.
async function reach(url: string | URL, init: RequestInit, ms: number): Promise<Response> {
  const timeout = AbortSignal.timeout(ms);
  try {
    return await fetch(url, { ...init, signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  } catch (err) {
    // The caller's own abort stays an abort.
    if (init.signal?.aborted) throw err;
    throw new UnreachableError();
  }
}

// `code` is OAuth's error code from the answer ("invalid_grant": the refresh token is dead).
export class TokenError extends OnshapeError {
  constructor(
    status: number,
    readonly code: string | null,
  ) {
    super(`Onshape token request failed (${status}${code ? ` ${code}` : ""})`, status);
  }
}

export async function requestToken(params: Record<string, string>): Promise<TokenResponse> {
  const res = await reach(
    `${OAUTH_BASE}/oauth/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        ...params,
        client_id: onshapeClientId(),
        client_secret: onshapeClientSecret(),
      }),
    },
    TOKEN_MS,
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    throw new TokenError(res.status, typeof body?.error === "string" ? body.error : null);
  }
  return res.json();
}

export async function saveTokens(memberId: string, t: TokenResponse) {
  const values = {
    accessTokenEnc: encrypt(t.access_token),
    refreshTokenEnc: encrypt(t.refresh_token),
    expiresAt: new Date(Date.now() + t.expires_in * 1000),
  };
  await db
    .insert(schema.onshapeTokens)
    .values({ memberId, ...values })
    .onConflictDoUpdate({ target: schema.onshapeTokens.memberId, set: values });
  await db.update(schema.members).set({ onshapeConnected: true }).where(eq(schema.members.id, memberId));
}

export async function disconnect(memberId: string) {
  await db.delete(schema.onshapeTokens).where(eq(schema.onshapeTokens.memberId, memberId));
  await db.update(schema.members).set({ onshapeConnected: false }).where(eq(schema.members.id, memberId));
}

// A token sealed under an older ONSHAPE_TOKEN_KEY can't be opened (the key was replaced when the
// site moved off Vercel, 2026-11-07): the member counts as not connected and connects again.
function openSealed(sealed: string): string | null {
  try {
    return decrypt(sealed);
  } catch {
    return null;
  }
}

const tokenRow = async (memberId: string) => (await db.select().from(schema.onshapeTokens).where(eq(schema.onshapeTokens.memberId, memberId)).limit(1))[0];
const live = (row: { expiresAt: Date }) => row.expiresAt.getTime() - Date.now() > 60_000;

// Refreshes running now, one per member: eight thumbnail workers reaching an expired token at
// once refresh it once and share the new one (a second refresh with the used refresh token was
// refused, which disconnected the member mid-sync). The site is one server process, so this is
// enough, and no row lock or pool connection is held while Onshape answers. Shared by every copy of
// this file in the process (processState), or a page and an API route could each refresh at once.
const refreshing = processState("onshape:refreshing", () => new Map<string, Promise<string>>());

// `rejected`: the access token Onshape just refused (a 401 before its expiry: a new sign-in, a
// revoked grant), so a new one is fetched unless someone already replaced it.
async function accessToken(memberId: string, rejected?: string): Promise<string> {
  const row = await tokenRow(memberId);
  if (!row) throw new NotConnectedError();
  const stored = live(row) ? openSealed(row.accessTokenEnc) : null;
  if (stored && stored !== rejected) return stored;
  let running = refreshing.get(memberId);
  if (!running) {
    running = refreshToken(memberId, row).finally(() => refreshing.delete(memberId));
    refreshing.set(memberId, running);
  }
  return running;
}

async function refreshToken(memberId: string, row: typeof schema.onshapeTokens.$inferSelect): Promise<string> {
  const refresh = openSealed(row.refreshTokenEnc);
  if (!refresh) {
    await disconnect(memberId);
    throw new NotConnectedError();
  }
  let t: TokenResponse;
  try {
    t = await requestToken({ grant_type: "refresh_token", refresh_token: refresh });
  } catch (err) {
    // Only a refresh token Onshape calls dead disconnects the member; an outage, a timeout or
    // another refusal leaves them connected for the next try.
    if (!(err instanceof TokenError) || err.code !== "invalid_grant") throw err instanceof TokenError ? new UnreachableError() : err;
    // Unless it was used by a refresh that already saved a newer token.
    const now = await tokenRow(memberId);
    const theirs = now && now.refreshTokenEnc !== row.refreshTokenEnc && live(now) ? openSealed(now.accessTokenEnc) : null;
    if (theirs) return theirs;
    await disconnect(memberId);
    throw new NotConnectedError();
  }
  const saved = await db
    .update(schema.onshapeTokens)
    .set({ accessTokenEnc: encrypt(t.access_token), refreshTokenEnc: encrypt(t.refresh_token), expiresAt: new Date(Date.now() + t.expires_in * 1000) })
    .where(eq(schema.onshapeTokens.memberId, memberId))
    .returning({ memberId: schema.onshapeTokens.memberId });
  // Disconnected while Onshape answered.
  if (!saved.length) throw new NotConnectedError();
  return t.access_token;
}

// This allowance year's calls (config/onshapeBudget.ts: from the last renewal day), read at
// most once a minute per server. `counts` holds it and today's cap below, one for the process.
const counts = processState("onshape:counts", () => ({ year: null as { at: number; start: string; calls: number } | null, cap: null as { day: string; cap: number } | null }));
export async function yearCalls(): Promise<number> {
  const start = allowanceYearStart(new Date().toISOString().slice(0, 10));
  const yearCache = counts.year;
  if (yearCache && yearCache.start === start && Date.now() - yearCache.at < 60_000) return yearCache.calls;
  const [row] = await db.select({ n: sum(schema.onshapeUsage.calls) }).from(schema.onshapeUsage).where(gte(schema.onshapeUsage.day, start));
  const before = start <= COUNTING_STARTED ? CALLS_BEFORE_COUNTING : 0;
  counts.year = { at: Date.now(), start, calls: before + Number(row?.n ?? 0) };
  return counts.year.calls;
}

// Today's team cap, paced over what's left of the year (config/onshapeBudget.ts pacedDailyCap):
// worked out once a day per server from the calls before today.
export async function todayCap(): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  if (counts.cap?.day === today) return counts.cap.cap;
  const start = allowanceYearStart(today);
  const [row] = await db
    .select({ n: sum(schema.onshapeUsage.calls) })
    .from(schema.onshapeUsage)
    .where(and(gte(schema.onshapeUsage.day, start), lt(schema.onshapeUsage.day, today)));
  const before = start <= COUNTING_STARTED ? CALLS_BEFORE_COUNTING : 0;
  counts.cap = { day: today, cap: pacedDailyCap(before + Number(row?.n ?? 0), today) };
  return counts.cap.cap;
}

// What admins added to today's cap (Profile → Allow more today). Kept beside the other outside APIs'
// daily counts, so a restart doesn't lose it.
const EXTRA = "onshape-extra";
async function extraCalls(day: string): Promise<number> {
  const { apiUsage } = schema;
  const [row] = await db.select({ n: apiUsage.calls }).from(apiUsage).where(and(eq(apiUsage.day, day), eq(apiUsage.service, EXTRA)));
  return row?.n ?? 0;
}
// An admin allowed more today: a big job that waits for quiet days may use it.
export const moreAllowedToday = async () => (await extraCalls(new Date().toISOString().slice(0, 10))) > 0;
export async function allowMoreToday() {
  const { apiUsage } = schema;
  await db
    .insert(apiUsage)
    .values({ day: new Date().toISOString().slice(0, 10), service: EXTRA, calls: ALLOW_MORE_CALLS })
    .onConflictDoUpdate({ target: [apiUsage.day, apiUsage.service], set: { calls: sql`${apiUsage.calls} + ${ALLOW_MORE_CALLS}` } });
}

// For the Profile page and the update popup: the team's calls today and this allowance year,
// today's paced cap (with what admins added), what an Update may still use today, and whether
// Onshape itself said the year is used up.
export async function teamUsage() {
  const today = new Date().toISOString().slice(0, 10);
  const [[row], year, cap, extra] = await Promise.all([db.select({ calls: schema.onshapeUsage.calls }).from(schema.onshapeUsage).where(eq(schema.onshapeUsage.day, today)), yearCalls(), todayCap(), extraCalls(today)]);
  const used = row?.calls ?? 0;
  const usedUp = quotaUsedUp();
  const forUpdates = usedUp ? 0 : Math.max(0, Math.min(dayLimit(cap, "priority", extra) - used, yearLimit("priority", today) - year));
  return { today: used, year, cap: cap + extra, daysLeft: daysLeftInYear(today), forUpdates, usedUp };
}

// The team's count of one more call, refused (nothing counted) past today's cap or the year's.
async function countTeamCall(priority: CallPriority) {
  const background = priority === "background";
  const today = new Date().toISOString().slice(0, 10);
  const year = await yearCalls();
  if (year >= yearLimit(priority, today)) throw new TeamBudgetError(year >= YEARLY_CALLS ? "year" : "protected", background);
  const cap = await todayCap();
  // What admins added is read only once the day's own share is used, so most calls don't ask.
  if (await takeTeamCall(today, dayLimit(cap, priority), background)) return;
  const extra = background ? 0 : await extraCalls(today);
  if (extra && (await takeTeamCall(today, dayLimit(cap, priority, extra), background))) return;
  throw new TeamBudgetError("day", background);
}

// Counts one call when today's are under `limit`, in one statement, so two can't both take the last.
async function takeTeamCall(today: string, limit: number, background: boolean): Promise<boolean> {
  if (limit < 1) return false;
  const { onshapeUsage } = schema;
  const [row] = await db
    .insert(onshapeUsage)
    .values({ day: today, calls: 1, background: background ? 1 : 0 })
    .onConflictDoUpdate({
      target: onshapeUsage.day,
      set: { calls: sql`${onshapeUsage.calls} + 1`, background: sql`${onshapeUsage.background} + ${background ? 1 : 0}` },
      setWhere: sql`${onshapeUsage.calls} < ${limit}`,
    })
    .returning({ calls: onshapeUsage.calls });
  if (!row) return false;
  if (counts.year) counts.year.calls++;
  return true;
}

// Counts one call for the member (shown on Profile), then for the team; throws when the team's
// calls are spent, and gives the member's count back. A member's limit is the team's for the day,
// and their calls are part of the team's, so the team's count enforces both.
async function countCall(memberId: string, priority: CallPriority) {
  const today = new Date().toISOString().slice(0, 10);
  const { onshapeTokens } = schema;
  const [row] = await db
    .update(onshapeTokens)
    .set({
      callsToday: sql`case when ${onshapeTokens.callsDay} = ${today} then ${onshapeTokens.callsToday} + 1 else 1 end`,
      callsDay: today,
    })
    .where(eq(onshapeTokens.memberId, memberId))
    .returning({ calls: onshapeTokens.callsToday });
  if (!row) throw new NotConnectedError();
  try {
    await countTeamCall(priority);
  } catch (err) {
    await db
      .update(onshapeTokens)
      .set({ callsToday: sql`greatest(${onshapeTokens.callsToday} - 1, 0)` })
      .where(and(eq(onshapeTokens.memberId, memberId), eq(onshapeTokens.callsDay, today)));
    throw err;
  }
}

// Onshape's Retry-After in seconds (a number or an HTTP date), or null when it gives none.
function retryAfter(res: Response): number | null {
  const h = res.headers.get("retry-after");
  if (!h) return null;
  const n = Number(h);
  if (Number.isFinite(n)) return Math.max(0, n);
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.max(0, (at - Date.now()) / 1000) : null;
}
const RETRY_WAIT_MS = 10_000;

export type OnshapeClient = {
  json<T = unknown>(path: string, init?: RequestInit): Promise<T>;
  // Binary responses (thumbnails, exports). Takes an API path or an absolute Onshape URL.
  raw(pathOrUrl: string, init?: RequestInit): Promise<Response>;
  calls: number;
  // The same calls by kind of endpoint ("bom", "massproperties", "tessellatedfaces"…), for the
  // log line each flow writes (logCalls), so we see where the yearly allowance goes.
  kinds: Record<string, number>;
  // Seconds spent waiting for Onshape, by the same kinds.
  waited: Record<string, number>;
};

// What kind of Onshape endpoint a path is: its last word that isn't an id or a wvm letter.
export function callKind(path: string, method = "GET"): string {
  const words = path.replace(/^https:\/\/[^/]+/, "").split("?")[0].split("/").filter((w) => w && !/^[0-9a-f]{24}$/i.test(w) && !/^(api|v\d+|d|w|v|m|e|p|s|partid)$/i.test(w) && !/^\d+x\d+$/.test(w));
  const kind = words.at(-1) ?? "other";
  return method === "GET" ? kind : `${kind} ${method}`;
}

// One line in the server log (journalctl -u orbitparts) per flow: how many calls, by kind.
export function logCalls(flow: string, ...clients: (OnshapeClient | null | undefined)[]) {
  const kinds: Record<string, number> = {};
  const waited: Record<string, number> = {};
  let total = 0;
  for (const c of clients) {
    if (!c) continue;
    total += c.calls;
    for (const [k, n] of Object.entries(c.kinds)) kinds[k] = (kinds[k] ?? 0) + n;
    for (const [k, s] of Object.entries(c.waited)) waited[k] = (waited[k] ?? 0) + s;
  }
  if (!total) return;
  const list = Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}=${n}${waited[k] >= 1 ? `(${waited[k].toFixed(1)}s)` : ""}`).join(" ");
  console.info(`onshape calls flow=${flow} total=${total} ${list}`);
}

// Onshape gave no answer (a limit of its own or ours, the sign-in, an outage): that says nothing about
// what was asked for, so it's never read as "nothing changed" or "has no colours".
export const isNoAnswer = (err: unknown) =>
  err instanceof BudgetError || err instanceof QuotaError || err instanceof RateLimitError || err instanceof NotConnectedError || err instanceof UnreachableError || err instanceof TokenError || (err instanceof OnshapeError && err.status === 401);

// A client bound to one member and one Onshape host (cad.onshape.com or the Enterprise domain).
// `background`: work nobody is waiting on (thumbnails after a sync, previews re-made when opened),
// which stops first when the team's calls run low. `priority`: a member's Update BOM or Update
// CAD and its commit, which may use the day's reserve (config/onshapeBudget.ts). `flow`: what the
// calls are for ("check-bom", "files"…, the words of its logCalls line), kept per member and day for
// Profile's month (usageBy.ts, Harel 2026-12-31); unnamed ones count as "background" or "other".
export function onshapeClient(memberId: string, baseUrl: string, { background = false, priority = false, flow }: { background?: boolean; priority?: boolean; flow?: string } = {}): OnshapeClient {
  const level: CallPriority = background ? "background" : priority ? "priority" : "normal";
  const flowName = flow ?? (background ? "background" : "other");
  async function call(pathOrUrl: string, init: RequestInit, accept: string) {
    const url = /^https:\/\//.test(pathOrUrl) ? pathOrUrl : `${baseUrl}/api/v10/${pathOrUrl}`;
    // Never send the member's token anywhere but their Onshape host.
    if (new URL(url).origin !== new URL(baseUrl).origin) throw new OnshapeError("Unexpected Onshape link.");
    const kind = callKind(url, init.method ?? "GET");
    // Each request sent to Onshape is one call: the token comes first, so a missing connection
    // costs nothing, and a retry (after a 401 or a 429) is counted again.
    const send = async (rejected?: string) => {
      if (quotaUsedUp()) throw new QuotaError();
      const token = await accessToken(memberId, rejected);
      await countCall(memberId, level);
      // Saved beside the request, not before it; a failed save only loses the split, never the call.
      const split = countFlow(new Date().toISOString().slice(0, 10), memberId, flowName, background).catch((err) => console.warn("onshape usage split not saved", err));
      client.calls++;
      client.kinds[kind] = (client.kinds[kind] ?? 0) + 1;
      const headers = {
        Accept: accept,
        // A file upload (FormData) sets its own multipart type.
        ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
        Authorization: `Bearer ${token}`,
        ...init.headers,
      };
      // Exports and thumbnails answer with a redirect, sometimes to another Onshape host. fetch drops
      // the token when following a redirect to another host, so follow Onshape redirects by hand.
      const at = performance.now();
      const took = () => (client.waited[kind] = (client.waited[kind] ?? 0) + (performance.now() - at) / 1000);
      let res = await reach(url, { ...init, headers, redirect: "manual" }, API_MS).finally(took);
      await split;
      for (let hops = 0; hops < 3 && res.status >= 300 && res.status < 400; hops++) {
        const next = new URL(res.headers.get("location") ?? "", url);
        if (next.protocol !== "https:" || !/(^|\.)onshape\.com$/i.test(next.hostname)) {
          throw new OnshapeError("Unexpected Onshape link.");
        }
        res = await reach(next, { headers, redirect: "manual", signal: init.signal }, API_MS);
      }
      return { res, token };
    };
    let { res, token } = await send();
    // Onshape can drop an access token before its expiry (a new sign-in, a revoked grant):
    // refresh it once and try again.
    if (res.status === 401) ({ res, token } = await send(token));
    // Onshape's own rate limit: wait as long as it asks (up to RETRY_WAIT_MS) and try once more.
    if (res.status === 429) {
      const wait = retryAfter(res) ?? 2;
      if (wait * 1000 <= RETRY_WAIT_MS) {
        await new Promise((r) => setTimeout(r, Math.max(wait * 1000, 500)));
        ({ res } = await send());
      }
      if (res.status === 429) throw new RateLimitError(retryAfter(res));
    }
    const name = url.replace(/^https:\/\/[^/]+/, "").split("?")[0];
    // A rejected request is not a lost connection: only a dead refresh token disconnects.
    if (res.status === 401) throw new OnshapeError(`Onshape rejected ${name} (401). Try again, or reconnect Onshape on your profile.`, 401);
    if (res.status === 403 || res.status === 404) {
      throw new OnshapeError("Onshape refused access to this document. Check that your account can open it.", res.status);
    }
    if (res.status === 402) {
      rememberQuota();
      throw new QuotaError();
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) throw new UnreachableError();
    if (!res.ok) {
      // Onshape's own words, on screen and in the server log: a bare "400" said nothing (Harel, 2026-12-24).
      const text = await res.text().catch(() => "");
      let why = "";
      try {
        why = String((JSON.parse(text) as { message?: unknown }).message ?? "").slice(0, 300);
      } catch {}
      console.warn(`onshape refused ${init.method ?? "GET"} ${name} status=${res.status} ${(why || text).replace(/\s+/g, " ").slice(0, 300)}`);
      throw new OnshapeError(`Onshape returned ${res.status} for ${name}${why ? `: ${why}` : ""}`, res.status);
    }
    return res;
  }

  const client: OnshapeClient = {
    calls: 0,
    kinds: {},
    waited: {},
    async json<T>(path: string, init: RequestInit = {}): Promise<T> {
      return (await call(path, init, "application/json")).json() as Promise<T>;
    },
    raw: (pathOrUrl, init = {}) => call(pathOrUrl, init, "*/*"),
  };
  return client;
}
