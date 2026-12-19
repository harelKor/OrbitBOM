import type { SceneTools } from "@/components/viewer/types";
import { contacts, screwChecks, worldBoxes } from "@/lib/check/connections";
import type { Link, SuggestGraph } from "@/lib/naming/suggest";

// Reads how a system's parts sit together off the loaded 3D model, for the Naming panel's Suggest
// (plan/part-naming.md): each part's size, centre and rigid body, and which parts touch or are
// screwed together. All in the browser, no Onshape calls; the Design check's own maths
// (check/connections.ts). Screws and other parts outside the list still count as what joins two
// parts of it.
export async function namingGraph(
  tools: SceneTools,
  partByKey: Map<string, { id: string; name: string }>,
  partIds: string[],
  progress: (text: string) => void = () => {},
): Promise<SuggestGraph> {
  await tools.whenLoaded();
  const wanted = new Set(partIds);
  const placed = tools.checkParts().filter((p) => partByKey.has(p.key));
  const list = placed.map((p) => ({ key: p.key, name: partByKey.get(p.key)!.name, geometry: p.geometry, matrix: p.matrix }));
  const boxes = worldBoxes(list);
  const idOf = (i: number) => partByKey.get(list[i].key)!.id;

  // Each part: the biggest copy's box, and its rigid body (Onshape's Fastened mates and Groups).
  const parts = new Map<string, SuggestGraph["parts"][number]>();
  placed.forEach((p, i) => {
    const id = idOf(i);
    if (!wanted.has(id)) return;
    const size = boxes[i].getSize(boxes[i].min.clone());
    const vol = size.x * size.y * size.z;
    const centre = boxes[i].getCenter(boxes[i].min.clone());
    const body = tools.groupOf({ m: p.m, i: p.i }).map((c) => `${c.m}:${c.i}`).sort()[0] ?? null;
    const was = parts.get(id);
    if (!was || vol > was.size) parts.set(id, { id, size: vol, pos: [centre.x, centre.y, centre.z], body });
  });

  const links: Link[] = [];
  const counted = new Set<string>();
  const add = (a: string, b: string, kind: Link["kind"], n = 1) => {
    if (a === b || !wanted.has(a) || !wanted.has(b)) return;
    const key = `${kind}|${a < b ? `${a}|${b}` : `${b}|${a}`}`;
    if (counted.has(key) && kind !== "screw") return;
    counted.add(key);
    links.push({ a, b, kind, n });
  };
  // Rigid: copies of one body.
  const byBody = new Map<string, string[]>();
  for (const p of parts.values()) if (p.body) byBody.set(p.body, [...(byBody.get(p.body) ?? []), p.id]);
  for (const ids of byBody.values()) for (let x = 1; x < ids.length; x++) add(ids[0], ids[x], "rigid");

  progress("Finding what touches what");
  let tick = performance.now();
  const pause = async () => {
    if (performance.now() - tick < 30) return;
    await new Promise((r) => setTimeout(r, 0));
    tick = performance.now();
  };
  for (const [i, j] of await contacts(list, boxes, { pause })) add(idOf(i), idOf(j), "touch");

  // Screws need the meshes' round faces, worked out in the viewer's workers after they load.
  progress("Reading screws");
  for (let t = 0; t < 25 && placed.some((p) => !p.geometry.userData.topology); t++) await new Promise((r) => setTimeout(r, 200));
  if (placed.every((p) => p.geometry.userData.topology)) {
    for (const h of screwChecks(list, boxes).held) add(idOf(h.a), idOf(h.b), "screw", h.screws);
  }
  return { parts: [...parts.values()], links };
}
