// The Demo Bot's 3D model for CAD recordings (record/cad-*.ts, design-*.ts…). Local dev has no
// Onshape and no R2, so the demo robot's CAD page has no 3D. A clip that needs it calls
// `demoModel(page)` in its `prepare`: the robot gets a "built" model row (onshape_cache, the
// demo seed's wipe removes it) and the page's model requests are answered with the 3D sandbox's
// robot (/api/dev/viewer, src/lib/model/sandbox.ts), its systems and most of its parts renamed to
// the demo robot's (Drivetrain, Intake, Elevator), so names, comment tags and Isolate match the
// page. The BOM pages' 3D (dashboard, the Intake's system page, a part window's 3D part and
// Locate in robot) read the same model; their cards' parts are those renamed ones (PARTS).
// `endDemoModel()` in the clip's last step takes the row away again.
import { gzipSync } from "node:zlib";
import type { Page } from "playwright-core";
import { Pool } from "pg";
import { encodeMeshes, type Mesh } from "../../src/lib/model/mesh";
import { sandboxStudio } from "../../src/lib/model/sandbox";
import { DEMO_ROBOT_ID, demoId, localDatabaseUrl } from "./local";

// The seed's made-up Onshape ids (seed.ts fakeHex / partOnshapeId), so the keys match its parts.
const fakeHex = (name: string, n = 24) => demoId(name).replace(/-/g, "").slice(-n).padStart(n, "0");
const DID = fakeHex("onshape:did");
export const demoPartKey = (sys: string, pn: string) => `${DID}:${fakeHex(`onshape:eid:${sys}`)}:J${fakeHex(`onshape:part:part:${sys}:${pn}`, 4).toUpperCase()}`;

// Sandbox system → demo system; sandbox part name → the demo part (system, number, name).
const SYSTEMS: Record<string, string> = { drive: "drivetrain", intake: "intake", elevator: "elevator" };
const PARTS: Record<string, [string, string, string]> = {
  "drive-frame-rail": ["drivetrain", "1690-26-101-02", "Frame Rail Front"],
  "drive-frame-side-tube": ["drivetrain", "1690-26-101-03", "Frame Rail Side"],
  "drive-bellypan": ["drivetrain", "1690-26-101-01", "Bellypan"],
  "drive-frame-gusset": ["drivetrain", "1690-26-111-01", "Swerve Module Plate"],
  "drive-battery-standoff": ["drivetrain", "1690-26-111-02", "Module Spacer"],
  "intake-intake-crossbar": ["intake", "1690-26-201-05", "Intake Cross Bar"],
  "intake-intake-side-plate": ["intake", "1690-26-201-01", "Intake Side Plate"],
  "intake-intake-roller-standoff": ["intake", "1690-26-221-01", "Roller Shaft"],
  "intake-intake-shield": ["intake", "1690-26-201-02", "Intake Bumper Plate"],
  "elevator-carriage-plate": ["elevator", "1690-26-501-01", "Carriage Plate"],
  "elevator-carriage-standoff": ["elevator", "1690-26-501-02", "Cable Guide"],
  "elevator-elevator-upright": ["elevator", "1690-26-502-01", "Elevator Side Plate L"],
  "elevator-arm-plate": ["elevator", "1690-26-511-02", "Carriage Back Plate"],
};
const part = (sys: string, pn: string) => demoPartKey(sys, pn);
// The Intake's versions as the seed keeps them (seed.ts seedCad), newest first: how far back each
// one is. An older one has the rollers lower, then no cross bar, one side plate, no bumper plate,
// so the version tree's views and Compare show changes.
const AGE: Record<string, number> = {
  [fakeHex("onshape:mv:v4v1")]: 0,
  [fakeHex("onshape:version:4")]: 1,
  [fakeHex("onshape:version:3")]: 2,
  [fakeHex("onshape:version:2")]: 3,
  [fakeHex("onshape:version:1")]: 4,
};
type Placement = { k: string; t: number[]; g?: number; s: number };
function olderBy(list: Placement[], age: number): Placement[] {
  let out = list.map((p) => (age >= 1 && p.k === part("intake", "1690-26-221-01") ? { ...p, t: p.t.map((x, i) => (i === 11 ? x - 0.02 : x)) } : p));
  if (age >= 2) out = out.filter((p) => p.k !== part("intake", "1690-26-201-05"));
  if (age >= 3) out = out.filter((p, i) => p.k !== part("intake", "1690-26-201-01") || out.findIndex((q) => q.k === p.k) === i);
  if (age >= 4) out = out.filter((p) => p.k !== part("intake", "1690-26-201-02"));
  return out;
}
// "sandbox:intake-intake-side-plate:PLATE" → the demo part's key (others keep the sandbox key).
export function demoKeyOf(k: string): string {
  const m = /^sandbox:([^:]+):/.exec(k);
  const to = m && PARTS[m[1]];
  return to ? part(to[0], to[1]) : k;
}

type Sandbox = { model: { placements: { k: string; t: number[]; g?: number }[]; groups: { systemIds: string[]; name: string }[] } & Record<string, unknown> };

let pool: Pool | null = null;
const db = () => (pool ??= new Pool({ connectionString: localDatabaseUrl(), max: 1, idleTimeoutMillis: 1000, allowExitOnIdle: true }));
const KEYS = [`robot-model:${DEMO_ROBOT_ID}`, `robot-model:${DEMO_ROBOT_ID}:basepart`];
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// `basepart`: the robot has a Basepart model too (the Basepart | Final switch); both draw the sandbox.
export async function demoModel(page: Page, opts: { basepart?: boolean } = {}) {
  const builtAt = new Date(Date.now() - 3600e3).toISOString();
  for (const key of opts.basepart ? KEYS : KEYS.slice(0, 1))
    await db().query("INSERT INTO onshape_cache (key, payload) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET payload = $2", [key, JSON.stringify({ built: { builtAt } })]);
  const origin = new URL(page.url()).origin;
  const sandbox = (await (await page.request.get(`${origin}/api/dev/viewer`)).json()) as Sandbox;
  // The viewer finds a placement's shape by the key's last part (the Onshape partId), so the
  // Part Studio file gets a copy of each shape under every demo partId it stands in for.
  const shapes = new Map(sandboxStudio().map((m) => [m.partId, m]));
  const meshes: Mesh[] = [...shapes.values()];
  const placements = sandbox.model.placements.map((p) => {
    const k = demoKeyOf(p.k);
    const pid = k.slice(k.lastIndexOf(":") + 1);
    if (k !== p.k && !meshes.some((m) => m.partId === pid)) meshes.push({ ...shapes.get(p.k.slice(p.k.lastIndexOf(":") + 1))!, partId: pid });
    return { ...p, k, s: 0 };
  });
  const file = gzipSync(encodeMeshes(meshes));
  await page.route(/\/api\/dev\/viewer\/studio\?demo=1$/, (route) => route.fulfill({ body: file, contentType: "application/octet-stream" }));
  const model = {
    ...sandbox.model,
    builtAt,
    sketches: [],
    studios: [`${origin}/api/dev/viewer/studio?demo=1`],
    keys: [`dev/demo/${file.length}`],
    placements,
    groups: sandbox.model.groups.map((g) => ({ ...g, systemIds: g.systemIds.map((id) => demoId(`system:${SYSTEMS[id] ?? id}`)) })),
  };
  // ?parts=1 (a part window's Locate in robot): the BOM parts by key come from the real route,
  // which reads them from the database (it has no model to send locally).
  await page.route(new RegExp(`/api/robots/${DEMO_ROBOT_ID}/model(\\?.*)?$`), async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const withParts = new URL(route.request().url()).searchParams.get("parts");
    const parts = withParts ? ((await (await route.fetch()).json()) as { parts?: unknown }).parts : undefined;
    return route.fulfill({ json: { model, parts } });
  });
  // A version from the tree (GET …/model/version?e=<owner>|<v|m>|<id>): that owner's parts, older
  // the further back it is.
  const names: Record<string, string> = Object.fromEntries(Object.values(PARTS).map(([sys, pn, name]) => [part(sys, pn), name]));
  for (const [k, n] of Object.entries((sandbox as unknown as { names: Record<string, string> }).names)) names[k] ??= n;
  await page.route(new RegExp(`/api/robots/${DEMO_ROBOT_ID}/model/version\\?`), (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const [owner, , id] = (new URL(route.request().url()).searchParams.get("e") ?? "").split("|");
    const g = model.groups.findIndex((x) => x.systemIds.includes(owner));
    const mine = g < 0 ? placements : placements.filter((p) => p.g === g).map((p) => ({ ...p, g: 0 }));
    const groups = g < 0 ? model.groups : [model.groups[g]];
    return route.fulfill({ json: { state: "ready", model: { studios: model.studios, keys: model.keys, placements: olderBy(mine, AGE[id] ?? 0), groups, names, sketches: [] } } });
  });
  // A Commit window's Before → After previews (POST /api/systems/<id>/preview): the part alone.
  const byPartId = new Map(Object.values(PARTS).map(([sys, pn]) => [demoId(`part:${sys}:${pn}`), part(sys, pn)]));
  await page.route(/\/api\/systems\/[^/]+\/preview$/, (route) => {
    const body = (route.request().postDataJSON() ?? {}) as { partId?: string; key?: string };
    const k = body.partId ? byPartId.get(body.partId) : body.key?.split(":").slice(0, 3).join(":");
    if (!k || !placements.some((p) => p.k === k)) return route.fulfill({ status: 404, json: { error: "No 3D preview for this part." } });
    return route.fulfill({ json: { model: { studios: model.studios, keys: model.keys, placements: [{ s: 0, k, t: IDENTITY }] } } });
  });
  // A part window's own 3D (POST /api/parts/<id>/model): the part alone, from the model's file, as
  // the server answers for a part the built model holds (src/lib/model/part.ts partModel).
  await page.route(/\/api\/parts\/[^/]+\/model$/, (route) => {
    const id = /\/api\/parts\/([^/]+)\/model$/.exec(new URL(route.request().url()).pathname)?.[1];
    const k = id ? byPartId.get(id) : undefined;
    if (route.request().method() !== "POST" || !k || !placements.some((p) => p.k === k)) return route.fallback();
    return route.fulfill({ json: { model: { studios: model.studios, keys: model.keys, placements: [{ s: 0, k, t: IDENTITY }] } } });
  });
  await page.reload({ waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
}

export async function endDemoModel() {
  await db().query("DELETE FROM onshape_cache WHERE key = ANY($1)", [KEYS]);
}
