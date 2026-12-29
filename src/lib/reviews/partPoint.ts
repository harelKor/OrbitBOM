import "server-only";
import { robotModel } from "@/lib/model/build";
import { placedBox } from "@/lib/model/layout";
import { fileBoxes } from "@/lib/model/spread";

// Where a part sits in the robot's kept 3D model (the middle of its first copy, assembly mm), so a
// comment written with no 3D view open, Claude's, still gets its tag there (Harel, 2026-12-29). Null
// when the model or the part isn't there. No Onshape calls.
export async function partPoints(robotId: string, keys: string[]): Promise<Map<string, [number, number, number]>> {
  const out = new Map<string, [number, number, number]>();
  if (!keys.length) return out;
  const model = await robotModel(robotId);
  for (const key of new Set(keys)) {
    const p = model?.placements.find((x) => x.k === key);
    const file = p && model!.keys[p.s];
    if (!p || !file) continue;
    const box = (await fileBoxes(file))?.[key.slice(key.lastIndexOf(":") + 1)];
    if (!box) continue;
    const b = placedBox(box, p.t);
    out.set(key, [0, 1, 2].map((k) => Math.round((b[k] + b[k + 3]) * 50000) / 100) as [number, number, number]);
  }
  return out;
}
