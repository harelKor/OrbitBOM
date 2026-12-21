import { contacts, screwChecks, touchArea, worldBoxes, type Inst } from "@/lib/check/connections";
import type { NamingInput } from "./suggest";

// What Suggest reads off a system's placed copies (plan/part-naming.md): every copy's box, how much
// surface each touching pair shares, and which copies each screw holds together. The 3D view calls
// it on the loaded model (components/naming/graph.ts); the tests' fixtures were made with it from a
// real system's STEP. The Design check's own maths (check/connections.ts), in metres.

// A placed copy: the Design check's Inst plus its BOM part, whether that part is made here (Suggest
// numbers those; bought ones only join them) and its rigid body when Onshape's mates give one.
export type NamingCopy = Inst & { part: string; made: boolean; body?: string | null };

type Opts = { pause?: () => Promise<void>; progress?: (text: string) => void; screws?: boolean };

export async function readNaming(list: NamingCopy[], opts: Opts = {}): Promise<NamingInput> {
  const boxes = worldBoxes(list);
  opts.progress?.("Finding what touches what");
  const touching = await contacts(list, boxes, { pause: opts.pause });
  const touches: NamingInput["touches"] = [];
  for (const [i, j] of touching) {
    // Two bought parts touching tell nothing about how the made ones group.
    if (!list[i].made && !list[j].made) continue;
    touches.push([i, j, touchArea(list, i, j)]);
    await opts.pause?.();
  }
  // Screws need the meshes' round faces (the viewer's workers add them after loading).
  const screws: NamingInput["screws"] = opts.screws === false ? [] : screwChecks(list, boxes).held.map((h) => [h.a, h.b, h.screws]);
  return {
    copies: list.map((c, i) => ({
      part: c.part,
      name: c.name,
      made: c.made,
      ...(c.body ? { body: c.body } : {}),
      min: boxes[i].min.toArray(),
      max: boxes[i].max.toArray(),
    })),
    touches,
    screws,
  };
}
