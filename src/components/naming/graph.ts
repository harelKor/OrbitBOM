import type { SceneTools } from "@/components/viewer/types";
import { readNaming, type NamingCopy } from "@/lib/naming/read";
import type { NamingInput } from "@/lib/naming/suggest";

// Reads how a system's parts sit together off the loaded 3D model, for the Naming panel's Suggest
// (plan/part-naming.md): every placed copy of the page's BOM parts with its box and rigid body, how
// much surface touching copies share, and which copies screws hold together (lib/naming/read.ts).
// All in the browser, no Onshape calls. `partIds`: the parts Suggest numbers; the rest (screws,
// bearings, spacers) only tie them together.
export async function namingGraph(
  tools: Pick<SceneTools, "whenLoaded" | "checkParts" | "groupOf">, // the page's 3D view, or the kept model with no view (modelTools.ts)
  partByKey: Map<string, { id: string; name: string }>,
  partIds: string[],
  progress: (text: string) => void = () => {},
): Promise<NamingInput> {
  await tools.whenLoaded();
  const wanted = new Set(partIds);
  const placed = tools.checkParts().filter((p) => partByKey.has(p.key));
  // Screws need the meshes' round faces, worked out in the viewer's workers after they load.
  progress("Reading screws");
  for (let t = 0; t < 25 && placed.some((p) => !p.geometry.userData.topology); t++) await new Promise((r) => setTimeout(r, 200));
  const list: NamingCopy[] = placed.map((p) => {
    const part = partByKey.get(p.key)!;
    // A rigid body only when Onshape's mates put the copy in one with others (a lone copy's "body"
    // is just itself).
    const body = tools.groupOf({ m: p.m, i: p.i });
    return {
      key: p.key,
      name: part.name,
      geometry: p.geometry,
      matrix: p.matrix,
      part: part.id,
      made: wanted.has(part.id),
      body: body.length > 1 ? body.map((c) => `${c.m}:${c.i}`).sort()[0] : null,
    };
  });
  let tick = performance.now();
  const pause = async () => {
    if (performance.now() - tick < 30) return;
    await new Promise((r) => setTimeout(r, 0));
    tick = performance.now();
  };
  return readNaming(list, { pause, progress, screws: placed.every((p) => p.geometry.userData.topology) });
}
