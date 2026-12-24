// npm run step-site:load -- <file.step>   a STEP file as a system on the local site
// npm run step-site:load -- change        what a team might change in Onshape next, for Update BOM
// npm run step-site:load -- remove        everything this added, taken out again
// Local database only. See README.md beside this.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { and, eq, inArray, like, or, sql } from "drizzle-orm";
import { fail, localDatabaseUrl } from "../tutorials/local";
import { readStepFile, slug, WORK } from "./read.mjs";
import { ENV, SITE_PORT } from "./settings.mjs";
import { ask, startStandIn } from "./stand-in.mjs";

localDatabaseUrl();
Object.assign(process.env, ENV);
if (!(globalThis as { __stepSite?: boolean }).__stepSite) fail("Run it with npm run step-site:load (it keeps the app away from the real Onshape).");

const ROBOT_ID = "57e90000-0000-4000-8000-000000000001";
const SYSTEM_ID = "57e90000-0000-4000-8000-000000000002";
const ROBOT = "STEP test robot";
type Loaded = { name: string; url: string; dids: string[]; parts: { name: string; quantity: number }[] };

// The app's own log lines about database traffic would drown the few lines that matter here.
for (const kind of ["log", "info"] as const) {
  const real = console[kind];
  console[kind] = (...a: unknown[]) => (/^(egress db|onshape calls|model mates)/.test(String(a[0])) ? undefined : real(...a));
}
const { db, schema } = await import("../../src/db");
const app = {
  ...(await import("../../src/lib/sync/updateBom")),
  ...(await import("../../src/lib/onshape/thumbnails")),
  ...(await import("../../src/lib/versions/cad")),
  ...(await import("../../src/lib/model/build")),
  ...(await import("../../src/lib/review/review")),
  ...(await import("../../src/lib/drawing/make")),
};
const { saveTokens } = await import("../../src/lib/onshape/client");
const { resolveMembership } = await import("../../src/lib/membership");
const { aiLogs, deletedRecords, inventoryItems, partHistory, robots, systems, parts, members, onshapeCache, onshapeTokens, storedFiles } = schema;
const steps = Date.now();
const say = (text: string) => console.log(`${((Date.now() - steps) / 1000).toFixed(0).padStart(4)} s  ${text}`);

// The Dev sign-in account, made as the button would make it, with a stand-in Onshape connection.
async function devMember() {
  const { NEXT_PUBLIC_SUPABASE_URL: url = "", SUPABASE_SERVICE_ROLE_KEY: service, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: open, DEV_LOGIN_EMAIL: email, DEV_LOGIN_PASSWORD: password } = process.env;
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url)) fail("NEXT_PUBLIC_SUPABASE_URL must be the Supabase on this computer.");
  if (!service || !open || !email || !password) fail(".env.local needs the Dev sign-in settings (README, Local development).");
  await createClient(url, service, { auth: { persistSession: false } }).auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Dev Admin" } });
  const { data } = await createClient(url, open, { auth: { persistSession: false } }).auth.signInWithPassword({ email, password });
  if (!data.user) fail("The Dev sign-in account can't sign in: check DEV_LOGIN_EMAIL and DEV_LOGIN_PASSWORD.");
  const member = await resolveMembership({ id: data.user.id, email, name: "Dev Admin", avatarUrl: null } as never);
  if (!member) fail("Put DEV_LOGIN_EMAIL in ADMIN_EMAILS too.");
  await saveTokens(member.id, { access_token: "step-site", refresh_token: "step-site", expires_in: 10 * 365 * 86400 });
  return member;
}

const filesUnder = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)])) : []);

// Linking a part writes its Onshape id and name onto the inventory item, which other local sites
// share: how the items were is kept beside the read file, and put back on remove.
const ITEMS = join(WORK, "items-before.json");
async function keepItems() {
  const rows = await db.select({ id: inventoryItems.id, onshapeKey: inventoryItems.onshapeKey, aliases: inventoryItems.aliases }).from(inventoryItems);
  writeFileSync(ITEMS, JSON.stringify(rows));
}
async function restoreItems(dids: string[]) {
  const before = new Map((existsSync(ITEMS) ? (JSON.parse(readFileSync(ITEMS, "utf8")) as { id: string; onshapeKey: string | null; aliases: string[] }[]) : []).map((i) => [i.id, i]));
  const ours = await db.select({ id: inventoryItems.id }).from(inventoryItems).where(or(...dids.map((d) => like(inventoryItems.onshapeKey, `${d}:%`))));
  for (const { id } of ours) await db.update(inventoryItems).set({ onshapeKey: before.get(id)?.onshapeKey ?? null, aliases: before.get(id)?.aliases ?? [] }).where(eq(inventoryItems.id, id));
}

async function remove() {
  const [system] = await db.select({ url: systems.assemblyUrl }).from(systems).where(eq(systems.id, SYSTEM_ID));
  const did = /documents\/(\w+)/.exec(system?.url ?? "")?.[1];
  const partIds = db.select({ id: parts.id }).from(parts).where(eq(parts.systemId, SYSTEM_ID));
  const n = (await partIds).length;
  // What a deleted robot would leave behind: its lines in the AI log and Recently deleted.
  const batches = db.select({ id: partHistory.batchId }).from(partHistory).innerJoin(parts, eq(parts.id, partHistory.partId)).where(eq(parts.systemId, SYSTEM_ID));
  await db.delete(aiLogs).where(inArray(aiLogs.batchId, batches));
  await db.delete(deletedRecords).where(sql`${deletedRecords.rows}::text like ${`%${SYSTEM_ID}%`}`);
  const gone = await db.delete(robots).where(eq(robots.id, ROBOT_ID)).returning({ id: robots.id });
  if (did) for (const dir of existsSync(WORK) ? readdirSync(WORK) : []) {
    const about = existsSync(join(WORK, dir, "system.json")) ? ((await ask(`/system/${encodeURIComponent(dir)}`)) as Loaded) : null;
    if (!about?.dids.includes(did)) continue;
    await restoreItems(about.dids);
    for (const d of about.dids) await db.delete(onshapeCache).where(like(onshapeCache.key, `%${d}%`));
    await ask(`/system/${encodeURIComponent(dir)}/reset`, { method: "POST" });
  }
  await db.delete(onshapeCache).where(or(like(onshapeCache.key, `%${ROBOT_ID}%`), like(onshapeCache.key, `%${SYSTEM_ID}%`)));
  const root = join(WORK, "r2", ENV.R2_BUCKET);
  const keys = filesUnder(root).filter((f) => !f.endsWith("#type")).map((f) => relative(root, f).split(sep).join("/"));
  for (let i = 0; i < keys.length; i += 500) await db.delete(storedFiles).where(inArray(storedFiles.key, keys.slice(i, i + 500)));
  rmSync(join(WORK, "r2"), { recursive: true, force: true });
  const email = process.env.DEV_LOGIN_EMAIL;
  const [member] = email ? await db.select({ id: members.id }).from(members).where(eq(members.email, email)) : [];
  if (member) {
    await db.delete(onshapeTokens).where(eq(onshapeTokens.memberId, member.id));
    await db.update(members).set({ onshapeConnected: false }).where(eq(members.id, member.id));
  }
  say(gone.length ? `Removed "${ROBOT}": ${n} parts, ${keys.length} files.` : "Nothing was loaded.");
}

async function load(file: string) {
  if (!existsSync(file)) fail(`No file at ${file}`);
  const name = slug(file);
  if (!existsSync(join(WORK, name, "system.json"))) {
    say("Reading the STEP file (about a minute, once per file)…");
    await readStepFile(file);
  }
  await remove();
  await keepItems();
  const about = (await ask(`/system/${encodeURIComponent(name)}`)) as Loaded;
  const member = await devMember();
  const code = /-(\d{3})\b/.exec(about.name)?.[1] ?? about.name;
  const year = 2000 + Number(/^\d{4}-(\d\d)-/.exec(about.name)?.[1] ?? 26);
  await db.insert(robots).values({ id: ROBOT_ID, name: ROBOT, year, kind: "robot_b" });
  await db.insert(systems).values({ id: SYSTEM_ID, robotId: ROBOT_ID, name: code, assemblyUrl: about.url });

  // The same steps as the Onshape panel's Sync as system (linkFinal in src/app/onshape/panel/actions.ts).
  const s = await app.updateBomFromOnshape(SYSTEM_ID, member.id, { force: true });
  say(`BOM ${s.version}: ${s.added.length} parts${s.unknownMachines.length ? `, unknown machines ${s.unknownMachines.join(", ")}` : ""}`);
  await app.refreshPartData(SYSTEM_ID, member.id);
  const [at] = await db.select({ v: systems.currentVersionId }).from(systems).where(eq(systems.id, SYSTEM_ID));
  if (at?.v) await app.pinModelToVersion(SYSTEM_ID, at.v);
  const built = await app.buildRobotModelFully(ROBOT_ID, member.id);
  say(`3D model: ${built.state}, ${"parts" in built ? built.parts : 0} copies placed`);
  const r = await app.suggestSystemParts(SYSTEM_ID, member.id);
  say(`Suggest: ${r.checked} checked, ${r.suggested} suggested, ${r.linked} linked`);
  const d = await app.drawFabricatedParts(SYSTEM_ID, member.id, Date.now() + 10 * 60_000);
  say(`Drawings: ${d.made.length} made, ${d.skipped.length} skipped, ${d.left.length} left`);
  if (d.skipped.length) {
    const nameOf = new Map((await db.select({ id: parts.id, name: parts.onshapeName }).from(parts).where(eq(parts.systemId, SYSTEM_ID))).map((p) => [p.id, p.name]));
    for (const x of d.skipped) console.log(`        ${nameOf.get(x.id)}: ${x.reason}`);
  }
  // Counted in the file and in the database, so a part lost on the way shows.
  const rows = await db.select({ q: parts.quantity }).from(parts).where(and(eq(parts.systemId, SYSTEM_ID), eq(parts.isManual, false)));
  const [want, got] = [about.parts, rows].map((l) => `${l.length} parts, ${l.reduce((t, p) => t + ("q" in p ? p.q : p.quantity), 0)} pieces`);
  if (want !== got) fail(`The file has ${want}; the site has ${got}.`);
  say(`Done: ${got}. Start the site with npm run step-site, then http://localhost:${SITE_PORT}/robots/${ROBOT_ID}`);
}

const [what, ...rest] = process.argv.slice(2);
mkdirSync(WORK, { recursive: true });
const stop = await startStandIn();
try {
  if (!what) fail("Which one?  npm run step-site:load -- <file.step> | change | remove");
  else if (what === "remove") await remove();
  else if (what === "change") {
    const [system] = await db.select({ url: systems.assemblyUrl }).from(systems).where(eq(systems.id, SYSTEM_ID));
    for (const dir of readdirSync(WORK)) {
      const about = existsSync(join(WORK, dir, "system.json")) ? ((await ask(`/system/${encodeURIComponent(dir)}`)) as Loaded) : null;
      if (about && about.url === system?.url) console.log(JSON.stringify(await ask(`/system/${encodeURIComponent(dir)}/change`, { method: "POST", body: rest.length ? readFileSync(rest[0]) : undefined }), null, 1));
    }
    say("Changed. On the system page: Update System.");
  } else await load(what);
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await stop();
}
process.exit(process.exitCode ?? 0);
