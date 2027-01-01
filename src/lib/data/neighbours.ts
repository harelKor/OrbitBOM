import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { modelPartsOfRobot } from "@/lib/data/parts";
import { modelSources, robotModel, type RobotModel } from "@/lib/model/build";
import { keptDocVersions } from "@/lib/versions/docVersions";
import { versionLabel } from "@/lib/versions/label";

const { cadUpdates, systemVersions } = schema;

// A system as Neighbours draws it: its state in the robot's 3D model (Update CAD's), never its BOM's. `label` and `at`:
// which version that is and since when; null when it was never updated from here.
export type Neighbour = { g: number; ids: string[]; name: string; label: string | null; at: string | null };
export type NeighbourModel = Pick<RobotModel, "studios" | "keys" | "placements"> & { builtAt: string };
export type NeighbourData = { model: NeighbourModel | null; systems: Neighbour[]; names: Record<string, string>; basepart: Pick<RobotModel, "studios" | "keys" | "placements"> | null };

// The other systems' 3D for the extension (plan/onshape-extension.md). `basepart`: the open tab is this system's
// Basepart assembly, so its own parts are in that model. Our database and signed links only, never Onshape.
export async function loadNeighbours(robotId: string, basepart: { systemId: string | null } | null): Promise<NeighbourData> {
  const [model, sources, parts, base] = await Promise.all([robotModel(robotId), modelSources(robotId), modelPartsOfRobot(robotId), basepart ? robotModel(robotId, basepart.systemId ?? undefined, "basepart") : null]);
  const only = (m: RobotModel | null) => m && { studios: m.studios, keys: m.keys, placements: m.placements.map(({ s, k, t, g }) => ({ s, k, t, g })) };
  if (!model) return { model: null, systems: [], names: {}, basepart: only(base) };
  const refs = new Map(sources.flatMap((s) => (s.wvm === "v" || s.wvm === "m" ? s.group.systemIds.map((id) => [id, { did: s.did, wvm: s.wvm, id: s.wvmid }] as const) : [])));
  const ids = [...refs.keys()];
  const [cad, bom] = ids.length
    ? await Promise.all([
        db.select({ systemId: cadUpdates.systemId, mv: cadUpdates.microversion, vid: cadUpdates.onshapeVersionId, label: cadUpdates.label, at: cadUpdates.createdAt }).from(cadUpdates).where(and(inArray(cadUpdates.systemId, ids), eq(cadUpdates.model, "final"))).orderBy(desc(cadUpdates.createdAt)),
        db.select({ systemId: systemVersions.systemId, seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef, at: systemVersions.committedAt }).from(systemVersions).where(and(inArray(systemVersions.systemId, ids), eq(systemVersions.state, "committed"))).orderBy(desc(systemVersions.seq)),
      ])
    : [[], []];
  const stateOf = async (id: string): Promise<{ label: string; at: string | null } | null> => {
    const ref = refs.get(id);
    if (!ref) return null;
    const c = cad.find((x) => x.systemId === id && (ref.wvm === "v" ? x.vid : x.mv) === ref.id);
    if (c) return { label: c.label, at: c.at.toISOString() };
    const v = bom.find((x) => x.systemId === id && [x.onshapeRef?.mv, x.onshapeRef?.vid, x.onshapeRef?.model?.wvmid].includes(ref.id));
    if (v) return { label: versionLabel(v), at: v.at?.toISOString() ?? null };
    const kept = ref.wvm === "v" ? (await keptDocVersions(ref.did))?.versions.find((x) => x.id === ref.id) : undefined;
    return kept ? { label: kept.name, at: null } : null;
  };
  const drawn = new Set(model.placements.map((p) => p.g ?? -1));
  const systems = await Promise.all(
    model.groups.flatMap((group, g) => (drawn.has(g) ? [{ group, g }] : [])).map(async ({ group, g }): Promise<Neighbour> => {
      const s = group.systemIds.length ? await stateOf(group.systemIds[0]) : null;
      return { g, ids: group.systemIds, name: group.name, label: s?.label ?? null, at: s?.at ?? null };
    }),
  );
  return {
    model: { ...only(model)!, builtAt: model.builtAt },
    systems: systems.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    names: Object.fromEntries(parts.map((p) => [p.key, p.name])),
    basepart: only(base),
  };
}
