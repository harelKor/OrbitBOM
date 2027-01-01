import "server-only";
import { sql, type SQLWrapper } from "drizzle-orm";
import { cache as perRender } from "react";
import { db, schema } from "@/db";
import { clone } from "./clone";

// Reads the server keeps in memory until their tables change. Supabase Free allows 5 GB of
// egress a month, and the app went to 9.4 GB re-reading the same small tables (the whole
// inventory, every part's status, the categories) on every page view and save (Harel,
// 2026-11-11). The site is one long-running Node process (deploy/), so memory survives between
// requests.
//
// `data_versions` holds one counter per watched table; a deferred trigger (migration 0083) adds
// one when a transaction that wrote the table commits, so the counter shows up together with the
// rows. Each read checks the counters (one tiny query, shared by a whole page render) and reuses
// what it loaded under the same counters. Writes from anywhere (the app, MCP, SQL in the
// dashboard) bump them, so nothing is stale.

export type Watched =
  | "inventory_items"
  | "inventory_categories"
  | "base_materials"
  | "bores"
  | "parts"
  | "systems"
  | "robots"
  | "members"
  | "part_drawings"
  | "part_reviews"
  | "inventory_groups"
  | "inventory_conditions"
  | "inventory_locations"
  | "material_colors"
  | "system_versions"
  | "lends"
  | "lend_items"
  | "project_access"
  | "batch_stock"
  | "robot_issues"
  | "robot_wirings";

// null when the counters can't be read (the migration hasn't run yet): every read goes to the
// database as before.
async function readVersions(): Promise<Map<string, number> | null> {
  try {
    const rows = await db.select().from(schema.dataVersions);
    return new Map(rows.map((r) => [r.name, r.version]));
  } catch {
    return null;
  }
}
// Once per server render; route handlers and actions read them per call.
const versions = perRender(readVersions);

// Kept by count and by an estimated size: a few big reads (every part of the team, the whole
// shelf) could otherwise fill the small server's memory (audit, 2026-11-14). The estimate is the
// value's JSON length times 3, about what V8's objects take for this kind of row data.
type Entry = { stamp: string; value: unknown; bytes: number };
const MAX_ENTRIES = 300;
const MAX_BYTES = 200 * 2 ** 20;
// One store for the whole process: the build puts this file in the pages' bundle and again in the
// API routes', so a store in the module was two, each reading and keeping the same tables (2026-12-23).
// Not in development, where an edited loader would go on answering with what it read before.
type Kept = { store: Map<string, Entry>; bytes: number; loading: Map<string, Promise<unknown>> };
const holder = globalThis as unknown as { orbitCache?: Kept };
const kept: Kept = (process.env.NODE_ENV === "production" ? holder.orbitCache : undefined) ?? { store: new Map(), bytes: 0, loading: new Map() };
if (process.env.NODE_ENV === "production") holder.orbitCache = kept;
// `loading`: loads in flight, so a burst of requests (the layout and a page side by side) reads once.
const { store, loading } = kept;

function sizeOf(value: unknown): number {
  try {
    return (JSON.stringify(value)?.length ?? 0) * 3;
  } catch {
    return MAX_BYTES; // can't tell (a cycle, a BigInt): not kept
  }
}

function forget(key: string) {
  const old = store.get(key);
  if (!old) return;
  store.delete(key);
  kept.bytes -= old.bytes;
}

function keep(key: string, stamp: string, value: unknown) {
  forget(key);
  const bytes = sizeOf(value);
  if (bytes > MAX_BYTES / 4) return; // one read that big isn't worth pushing everything else out
  store.set(key, { stamp, value, bytes });
  kept.bytes += bytes;
  while (store.size > MAX_ENTRIES || kept.bytes > MAX_BYTES) forget(store.keys().next().value!);
}

export async function cached<T>(key: string, tables: Watched[], load: () => Promise<T>): Promise<T> {
  const v = await versions();
  // A table without a counter isn't watched yet (its migration hasn't run): nothing would tell
  // the kept copy it's stale, so it reads the database as before.
  if (!v || tables.some((t) => !v.has(t))) return load();
  const stamp = tables.map((t) => v.get(t)).join(".");
  const hit = store.get(key);
  if (hit?.stamp === stamp) {
    // Most recently used last, so the oldest goes first when the store is full.
    store.delete(key);
    store.set(key, hit);
    // A copy: callers may change what they get (add a picture link, sort).
    return clone(hit.value) as T;
  }
  const id = `${stamp}|${key}`;
  let pending = loading.get(id) as Promise<T> | undefined;
  if (!pending) {
    pending = load().then((value) => {
      keep(key, stamp, value);
      return value;
    });
    loading.set(id, pending);
    pending.then(
      () => loading.delete(id),
      () => loading.delete(id),
    );
  }
  // Every caller gets its own copy, the stored value stays untouched.
  return clone(await pending);
}

// A Drizzle select kept under its own SQL and parameters.
export function cachedQuery<T>(query: PromiseLike<T> & { toSQL(): { sql: string; params: unknown[] } }, tables: Watched[]): Promise<T> {
  const { sql, params } = query.toSQL();
  return cached(`q:${sql}:${JSON.stringify(params)}`, tables, async () => await query);
}

// A cached list of rows of one table (with joins) that reloads only the rows that changed when
// only `own` tables' counters moved (audit 2026-11-25 PERF-9): one To Fab "+" used to re-read every
// column of every part of the robot. Postgres gives each row version a new `xmin`; the ids and
// versions we hold go to the database, which answers with only what differs (traffic into Supabase
// is free, out of it isn't; reading every id and xmin back was 65 KB a save, 2026-12-23). Rows that
// left the list drop out, new ones come in. Any other watched table moving reloads it all.
// `all` must return each row's id and version: its table's xmin (`"parts"."xmin"::text`), or with
// several `own` tables a hash of everything the row shows or is sorted by (`partVersion` in
// data/parts.ts). `manifest` selects { id, v } with the same ids and versions, one row per id, under
// the same joins, filter and order; `some` the full rows of the given ids.
export async function cachedRows<R>(
  own: Watched | Watched[],
  tables: Watched[],
  q: {
    all: PromiseLike<R[]> & { toSQL(): { sql: string; params: unknown[] } };
    manifest: () => SQLWrapper;
    some: (ids: string[]) => PromiseLike<R[]>;
    idOf: (row: R) => string;
    vOf: (row: R) => string;
  },
): Promise<R[]> {
  const { sql: text, params } = q.all.toSQL();
  const owned = Array.isArray(own) ? own : [own];
  const key = `rows:${text}:${JSON.stringify(params)}`;
  const v = await versions();
  if (!v || tables.some((t) => !v.has(t)) || owned.some((t) => !tables.includes(t))) return await q.all;
  const stamp = tables.map((t) => v.get(t)).join(".");
  const hit = store.get(key);
  if (hit?.stamp === stamp) {
    store.delete(key);
    store.set(key, hit);
    return clone(hit.value) as R[];
  }
  const id = `${stamp}|${key}`;
  let pending = loading.get(id) as Promise<R[]> | undefined;
  if (!pending) {
    const before = hit?.stamp.split(".");
    const now = stamp.split(".");
    const onlyOurs = !!before && before.length === now.length && tables.every((t, i) => owned.includes(t) || before[i] === now[i]);
    pending = (onlyOurs ? reloadChanged(hit!.value as R[], q) : Promise.resolve(q.all)).then((value) => {
      keep(key, stamp, value);
      return value;
    });
    loading.set(id, pending);
    pending.then(
      () => loading.delete(id),
      () => loading.delete(id),
    );
  }
  return clone(await pending);
}

async function reloadChanged<R>(old: R[], q: Parameters<typeof cachedRows<R>>[2]): Promise<R[]> {
  const held = new Map<string, R[]>();
  for (const row of old) {
    const k = q.idOf(row);
    const list = held.get(k);
    if (list) list.push(row);
    else held.set(k, [row]);
  }
  const ids = [...held.keys()];
  const vs = ids.map((id) => q.vOf(held.get(id)![0]));
  // What differs from the rows we hold: `pos` is the row's place in the list now, null when it left.
  const { rows: diff } = await db.execute<{ id: string; pos: string | null }>(sql`
    with now as (select m.id, m.v, row_number() over () as pos from ${q.manifest()} as m(id, v)),
      held as (select * from unnest(${sql.param(ids)}::uuid[], ${sql.param(vs)}::text[]) as h(id, v))
    select coalesce(now.id, held.id) as id, now.pos from now full join held on held.id = now.id
    where now.id is null or held.id is null or now.v is distinct from held.v`);
  const changed = diff.filter((d) => d.pos !== null).sort((a, b) => Number(a.pos) - Number(b.pos));
  const moved = new Set(diff.map((d) => d.id));
  const still = ids.filter((id) => !moved.has(id));
  // Most of the list changed (a bulk edit, a BOM update): one full read is cheaper.
  if (changed.length > (still.length + changed.length) / 3) return await q.all;
  const fresh = new Map<string, R[]>();
  if (changed.length) {
    for (const row of await q.some(changed.map((c) => c.id))) {
      const k = q.idOf(row);
      const list = fresh.get(k);
      if (list) list.push(row);
      else fresh.set(k, [row]);
    }
  }
  // The rows that stayed keep their order; each changed one goes in at its place, first to last.
  const out: R[] = [];
  let next = 0;
  let place = 0;
  for (const c of changed) {
    while (place < Number(c.pos) - 1 && next < still.length) {
      out.push(...held.get(still[next++])!);
      place++;
    }
    out.push(...(fresh.get(c.id) ?? []));
    place++;
  }
  while (next < still.length) out.push(...held.get(still[next++])!);
  return out;
}

// For tests.
export function clearCache() {
  store.clear();
  kept.bytes = 0;
  loading.clear();
}

// For tests: how much is kept.
export function cacheStats() {
  return { entries: store.size, bytes: kept.bytes };
}
