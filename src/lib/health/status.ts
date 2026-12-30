import "server-only";
import { existsSync } from "node:fs";
import { lstat, readFile, statfs } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { databaseLimit, ownDatabase } from "@/db/home";
import journal from "../../../drizzle/meta/_journal.json";
import { listObjects, storageConfigured, type ListedObject } from "@/lib/storage/r2";
import { ERROR_ALERT_COUNT, errorsLastHour } from "./appErrors";

// The few checks an uptime monitor and the deploy look at (safety net, 2026-11-14). Each is one
// small query or one R2 list, so they're cheap to run every few minutes.

// What this bundle's drizzle/ expects against what the database has applied. drizzle stores each
// migration's journal `when` as created_at. Compared in the database so one row comes back, not
// every applied migration: the monitor and /api/ready ask every 5 minutes (egress, 2026-11-21).
export async function migrationState() {
  const whens = journal.entries.map((e) => String(e.when));
  const list = sql`${`{${whens.join(",")}}`}::bigint[]`;
  const { rows } = await db.execute<{ applied: number; missing: string[]; ahead: number }>(sql`
    select
      (select count(distinct created_at)::int from drizzle.__drizzle_migrations) as applied,
      (select coalesce(array_agg(w::text), '{}') from unnest(${list}) w
         where not exists (select 1 from drizzle.__drizzle_migrations m where m.created_at = w)) as missing,
      (select count(distinct created_at)::int from drizzle.__drizzle_migrations m where m.created_at <> all(${list})) as ahead
  `);
  const r = rows[0];
  const gone = new Set(r.missing.map(Number));
  const missing = journal.entries.filter((e) => gone.has(e.when)).map((e) => e.tag);
  const expected = new Set(journal.entries.map((e) => e.when)).size;
  return { expected, applied: r.applied, missing, ahead: r.ahead, inSync: !missing.length && !r.ahead };
}

// /api/ready, which deploy/release.sh waits for before keeping a new release: the database answers
// and every migration this code needs is applied. A database ahead of the code (a rollback to an
// older release) is still ready: migrations are written to suit the code before them.
export async function readiness() {
  try {
    await db.execute(sql`select 1`);
  } catch (err) {
    return { ready: false, database: false, error: err instanceof Error ? err.message : String(err) };
  }
  const migrations = await migrationState().catch(() => null);
  return { ready: !!migrations && !migrations.missing.length, database: true, missingMigrations: migrations?.missing ?? null };
}

export const BACKUP_MAX_AGE_HOURS = 26;
export const HOURLY_BACKUP_MAX_AGE_HOURS = 3;
export const DATABASE_ALERT_SHARE = 0.8;
export const DISK_ALERT_SHARE = 0.85;
// The server's nightly pg_dump (deploy/backup.sh) and the app's own JSON backup (keep-alive). Only the
// nightly folder: a copy made hourly or before a migration must not hide a nightly one that stopped.
export const SQL_BACKUP_PREFIX = "backups/sql/daily/";
export const HOURLY_BACKUP_PREFIX = "backups/sql/hourly/";
// There while the season's hourly backups are turned on (systemctl enable, docs/runbook.md), so
// they are watched exactly as long as they're meant to run, with no second switch to forget.
const HOURLY_TIMER = "/etc/systemd/system/timers.target.wants/orbitparts-backup-hourly.timer";
const JSON_BACKUP_PREFIX = "backups/orbitparts-";
// A database dump less than this share of the one before it is no backup, though pg_dump closed it
// properly: an emptied or half-lost database dumps cleanly too. The data only grows, apart from
// clean-ups of a few MB, so half is far from a normal night (2026-12-30).
export const BACKUP_SHRINK_SHARE = 0.5;
// The weekly restore drill (deploy/move-db.sh drill, orbitparts-drill.timer): watched while its timer
// is on, like the hourly backups. It writes how the newest nightly backup loaded into a scratch database.
const DRILL_TIMER = "/etc/systemd/system/timers.target.wants/orbitparts-drill.timer";
const DRILL_RESULT = "/opt/orbitparts/shared/drill.json";
export const DRILL_MAX_AGE_HOURS = 8 * 24 + 12;

const hoursSince = (at: number) => Math.round(((Date.now() - at) / 3_600_000) * 10) / 10;

function newestAgeHours(list: ListedObject[]) {
  if (!list.length) return null;
  return hoursSince(Math.max(...list.map((o) => o.modified.getTime())));
}

// The newest database dump against the one saved before it (the auth rows beside a nightly dump are
// files of their own and left out). Null when it's fine or there is nothing to compare yet.
export function shrunkBackup(list: ListedObject[], share = BACKUP_SHRINK_SHARE) {
  const dumps = list.filter((o) => o.key.endsWith(".sql.gz") && !o.key.endsWith("-auth.sql.gz")).sort((a, b) => b.modified.getTime() - a.modified.getTime());
  const [newest, before] = dumps;
  if (!newest || !before || !before.bytes) return null;
  return newest.bytes < before.bytes * share ? { newest, before } : null;
}

const mb = (bytes: number) => `${Math.round((bytes / 2 ** 20) * 10) / 10} MB`;

// What the last restore drill wrote: { at, ok, detail }. Before its first Sunday (the timer turned on
// less than a drill's age ago) a missing file is fine.
async function drillCheck(): Promise<Check> {
  const text = await readFile(DRILL_RESULT, "utf8").catch(() => null);
  if (text === null) {
    const since = hoursSince((await lstat(DRILL_TIMER)).mtime.getTime());
    return { ok: since <= DRILL_MAX_AGE_HOURS, detail: since <= DRILL_MAX_AGE_HOURS ? "not run yet (weekly, Sunday 02:30 UTC)" : "no result: journalctl -u orbitparts-drill" };
  }
  const r = JSON.parse(text) as { at?: string; ok?: boolean; detail?: string };
  const age = r.at ? hoursSince(Date.parse(r.at)) : Infinity;
  return { ok: r.ok === true && age <= DRILL_MAX_AGE_HOURS, detail: `${r.ok ? "restored" : "FAILED"} ${age} h ago: ${r.detail ?? ""}` };
}

type Check = { ok: boolean; detail: string };

// Everything an alert should fire on: database down or nearly full (on our own server also its disk
// and Supabase's sign-in), migrations out of step with
// the live code, a nightly backup missing or far smaller than the night before, the weekly restore
// drill failing (while its timer is on), or server errors in the last hour.
export async function statusChecks(): Promise<{ ok: boolean; checks: Record<string, Check> }> {
  const checks: Record<string, Check> = {};
  const run = async (name: string, fn: () => Promise<Check>) => {
    checks[name] = await fn().catch((err) => ({ ok: false, detail: err instanceof Error ? err.message : String(err) }));
  };
  await run("database", async () => {
    const { rows } = await db.execute<{ bytes: string }>(sql`select pg_database_size(current_database())::bigint as bytes`);
    const share = Number(rows[0]?.bytes) / databaseLimit();
    return { ok: share < DATABASE_ALERT_SHARE, detail: `${Math.round(share * 1000) / 10}% of ${databaseLimit() / 1024 ** 2} MB` };
  });
  // With the data on our own server (src/db/home.ts): a full disk stops Postgres, and Supabase, now
  // only the sign-in, could be paused without anything else here noticing.
  if (ownDatabase()) {
    await run("disk", async () => {
      const d = await statfs("/");
      const share = 1 - d.bavail / d.blocks;
      return { ok: share < DISK_ALERT_SHARE, detail: `${Math.round(share * 100)}% used` };
    });
    await run("signIn", async () => {
      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, {
        headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "" },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      return { ok: res.ok, detail: `Supabase sign-in answered ${res.status}` };
    });
  }
  await run("migrations", async () => {
    const m = await migrationState();
    return { ok: m.inSync, detail: m.inSync ? `${m.applied} applied` : `missing ${m.missing.join(", ") || "none"}, ${m.ahead} newer than this code` };
  });
  const backup = (prefix: string, maxAge = BACKUP_MAX_AGE_HOURS, sizes = false) => async (): Promise<Check> => {
    if (!storageConfigured()) return { ok: false, detail: "R2 isn't configured" };
    const list = await listObjects(prefix);
    const age = newestAgeHours(list);
    if (age === null) return { ok: false, detail: "none yet" };
    const shrunk = sizes ? shrunkBackup(list) : null;
    if (shrunk) return { ok: false, detail: `newest ${age} h old, but ${mb(shrunk.newest.bytes)} against ${mb(shrunk.before.bytes)} the time before` };
    return { ok: age <= maxAge, detail: `newest ${age} h old` };
  };
  await run("sqlBackup", backup(SQL_BACKUP_PREFIX, BACKUP_MAX_AGE_HOURS, true));
  if (existsSync(HOURLY_TIMER)) await run("hourlyBackup", backup(HOURLY_BACKUP_PREFIX, HOURLY_BACKUP_MAX_AGE_HOURS, true));
  await run("jsonBackup", backup(JSON_BACKUP_PREFIX));
  if (existsSync(DRILL_TIMER)) await run("restoreDrill", drillCheck);
  // Server errors (src/instrumentation.ts → app_errors): a few in the last hour is a problem.
  await run("errors", async () => {
    const n = await errorsLastHour();
    return { ok: n < ERROR_ALERT_COUNT, detail: `${n} in the last hour` };
  });
  return { ok: Object.values(checks).every((c) => c.ok), checks };
}
