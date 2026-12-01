// A stand-in Auto Layout for the To Fab recordings (record/auto-layout.ts). Local dev has no R2, so
// a batch's layout (GET /api/groups/<id>/layout) lists every part as missing. A clip that needs the
// window calls `demoLayout(page)` in its `prepare`: the page's layout requests still go to the
// server (stock on the shelf, saved gap / margin / placements / faces), and the answer gets the
// batch's parts as plates from the 3D sandbox (src/lib/model/sandbox.ts), laid flat by the app's own
// flattenMesh and nested by advisePlate. The faces a member picks (Flip, Automatic) are saved by the
// app as usual and read back here, so the outline follows. The 3D preview loads the same shapes.
import { gzipSync } from "node:zlib";
import type { Page } from "playwright-core";
import { Pool } from "pg";
import { advisePlate, flattenMesh, type FlatPart, type StockPiece } from "../../src/lib/fab/layout";
import { encodeMeshes, type Mesh } from "../../src/lib/model/mesh";
import { sandboxStudio } from "../../src/lib/model/sandbox";
import { localDatabaseUrl } from "./local";

type V3 = [number, number, number];
type Body = { groupId?: string; missing?: { partId: string; name: string }[]; stock?: { pieces: StockPiece[] } | null; saved?: { faces?: Record<string, V3> } | null } & Record<string, unknown>;

// The plates the batch's parts become, in turn: the sandbox's hole plate leaning one way (so a
// Flip shows), the same plate smaller, and a plain panel.
function shapes(): Mesh[] {
  const by = new Map(sandboxStudio().map((m) => [m.partId, m]));
  const remap = (m: Mesh, id: string, f: (p: V3) => V3): Mesh => {
    const positions = new Float32Array(m.positions.length);
    for (let i = 0; i < m.positions.length; i += 3) positions.set(f([m.positions[i], m.positions[i + 1], m.positions[i + 2]]), i);
    return { ...m, partId: id, positions };
  };
  const plate = by.get("PLATE")!;
  const panel = by.get("PC_SHIELD")!;
  return [
    remap(plate, "DEMO_A", ([x, y, z]) => [1.8 * (x + 0.6 * y), 1.8 * y, z]),
    remap(plate, "DEMO_B", ([x, y, z]) => [x * 1.4, y * 1.4, z]),
    remap(panel, "DEMO_C", ([x, y, z]) => [x, y * 0.8, z]),
  ];
}

let pool: Pool | null = null;
const db = () => (pool ??= new Pool({ connectionString: localDatabaseUrl(), max: 1, idleTimeoutMillis: 1000, allowExitOnIdle: true }));

export async function demoLayout(page: Page) {
  const meshes = shapes();
  const file = gzipSync(encodeMeshes(meshes));
  const origin = new URL(page.url()).origin;
  const meshUrl = `${origin}/api/dev/demo-layout.obm`;
  await page.route(/\/api\/dev\/demo-layout\.obm$/, (route) => route.fulfill({ body: file, contentType: "application/octet-stream" }));
  await page.route(/\/api\/groups\/[^/]+\/layout(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const res = await route.fetch();
    const body = (await res.json().catch(() => null)) as Body | null;
    if (!res.ok() || !body?.groupId) return route.fulfill({ response: res });
    const missing = body.missing ?? [];
    const { rows } = await db().query<{ id: string; quantity: number }>("SELECT id, quantity FROM parts WHERE id = ANY($1)", [missing.map((m) => m.partId)]);
    const qty = new Map(rows.map((r) => [r.id, r.quantity]));
    const faces = body.saved?.faces ?? {};
    const parts = missing.flatMap((m, i) => {
      const mesh = meshes[i % meshes.length];
      const geom = flattenMesh(mesh.positions, mesh.indices, faces[m.partId] ?? null);
      if (!geom) return [];
      const part: FlatPart = { ...geom, partId: m.partId, name: m.name, quantity: Math.max(1, qty.get(m.partId) ?? 1) };
      return [{ ...part, meshUrl, onshapePartId: mesh.partId, chosen: !!faces[m.partId] }];
    });
    const url = new URL(route.request().url());
    const num = (k: string, d: number) => (url.searchParams.has(k) ? Number(url.searchParams.get(k)) : d);
    const { advice, nest } = advisePlate(parts, body.stock?.pieces ?? [], num("gap", 8), num("margin", 10));
    return route.fulfill({ json: { ...body, parts, missing: [], advice, layout: nest } });
  });
}
