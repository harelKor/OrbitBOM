import "server-only";
import { gunzipSync } from "node:zlib";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { isPrototypes } from "@/config/robotKinds";
import { cachedQuery } from "@/lib/data/cache";
import { getObject, putObject } from "@/lib/storage/r2";
import { groupBoxes, shifted, spreadGroups, type Box, type Shift } from "./layout";
import { decodeMeshes } from "./mesh";

// The Prototypes entry's whole 3D view (Harel, 2026-12-20): every prototype shows, the standalone
// ones beside the main assemblies (layout.ts). Done when the model is read, so ticking a prototype
// into a main moves it at once without a rebuild, and no Onshape call is made: each part's size
// comes from its Part Studio file in R2, worked out once and kept next to it as "<file>.box.json"
// (a Part Studio file never changes under its name).

const { robots, systems } = schema;

type PartBoxes = Record<string, Box>;

// Each part's size and place in one Part Studio file.
export async function fileBoxes(key: string): Promise<PartBoxes | null> {
  const boxKey = key.replace(/\.bin\.gz$/, "") + ".box.json";
  const kept = await getObject(boxKey).catch(() => null);
  if (kept) return (await kept.json()) as PartBoxes;
  const res = await getObject(key).catch(() => null);
  if (!res) return null;
  const bytes = gunzipSync(new Uint8Array(await res.arrayBuffer()));
  const out: PartBoxes = {};
  for (const m of decodeMeshes(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)) {
    const b: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const p = m.positions;
    for (let i = 0; i < p.length; i += 3)
      for (const k of [0, 1, 2]) {
        b[k] = Math.min(b[k], p[i + k]);
        b[k + 3] = Math.max(b[k + 3], p[i + k]);
      }
    if (p.length) out[m.partId] = b;
  }
  await putObject(boxKey, Buffer.from(JSON.stringify(out)), "application/json").catch((err) => console.warn("Part sizes not kept", key, err instanceof Error ? err.message : err));
  return out;
}

// The same, read once by this server: a file never changes under its name.
const fileMemo = new Map<string, Promise<PartBoxes | null>>();
export async function keptBoxes(key: string): Promise<PartBoxes | null> {
  const read = fileMemo.get(key) ?? fileBoxes(key).catch(() => null);
  fileMemo.set(key, read);
  const got = await read;
  if (!got) fileMemo.delete(key);
  while (fileMemo.size > 500) fileMemo.delete(fileMemo.keys().next().value!);
  return got;
}

// Each group's box, once per built model in this server's memory.
const boxMemo = new Map<string, Promise<(Box | null)[]>>();
const BOX_MEMO_MAX = 12;

type Spreadable = { rev: string; studios: string[]; placements: { s: number; k: string; t: number[]; g?: number }[]; groups?: { systemIds: string[] }[] };

function boxesOf(id: string, built: Spreadable): Promise<(Box | null)[]> {
  const memo = `${id}|${built.rev}`;
  let hit = boxMemo.get(memo);
  if (!hit) {
    hit = (async () => {
      const used = [...new Set(built.placements.map((p) => p.s))];
      const files = new Map<number, PartBoxes | null>();
      // Eight files at a time.
      for (let i = 0; i < used.length; i += 8) {
        const batch = used.slice(i, i + 8);
        const got = await Promise.all(batch.map((s) => fileBoxes(built.studios[s]).catch(() => null)));
        batch.forEach((s, j) => files.set(s, got[j]));
      }
      return groupBoxes(built.groups?.length ?? 1, built.placements, (s, partId) => files.get(s)?.[partId] ?? null);
    })();
    hit.catch(() => boxMemo.delete(memo));
    boxMemo.set(memo, hit);
    while (boxMemo.size > BOX_MEMO_MAX) boxMemo.delete(boxMemo.keys().next().value!);
  }
  return hit;
}

// Each group's shift on a Prototypes entry, or null (another kind, or nothing to move). `isOut`: a
// group that isn't drawn, so the others close up.
export async function prototypeShifts(robotId: string, id: string, built: Spreadable, isOut: (g: number) => boolean = () => false): Promise<(Shift | null)[] | null> {
  if (!built.groups?.length || built.groups.length < 2) return null;
  const [[robot], rows] = await Promise.all([
    cachedQuery(db.select({ kind: robots.kind, mains: robots.prototypeMains }).from(robots).where(eq(robots.id, robotId)), ["robots"]),
    cachedQuery(db.select({ id: systems.id, main: systems.prototypeMain }).from(systems).where(eq(systems.robotId, robotId)).orderBy(asc(systems.createdAt)), ["systems"]),
  ]);
  if (!robot || !isPrototypes(robot.kind)) return null;
  const mainOf = new Map(rows.map((r) => [r.id, r.main]));
  const boxes = (await boxesOf(id, built)).map((b, g) => (isOut(g) ? null : b));
  const shifts = spreadGroups(built.groups, boxes, (s) => mainOf.get(s) ?? null, robot.mains.map((m) => m.id));
  return shifts.some(Boolean) ? shifts : null;
}

// A model's placements, sketches and joints moved by their group's shift.
export function applyShifts<P extends { t: number[]; g?: number }, S extends { t: number[]; g?: number }, J extends { f: number[]; g: number }>(shifts: (Shift | null)[], model: { placements: P[]; sketches: S[]; joints?: J[] }) {
  const by = (g: number | undefined) => (g === undefined ? null : (shifts[g] ?? null));
  return {
    placements: model.placements.map((p) => (by(p.g) ? { ...p, t: shifted(p.t, by(p.g)!) } : p)),
    sketches: model.sketches.map((s) => (by(s.g) ? { ...s, t: shifted(s.t, by(s.g)!) } : s)),
    ...(model.joints ? { joints: model.joints.map((j) => (by(j.g) ? { ...j, f: shifted(j.f, by(j.g)!) } : j)) } : {}),
  };
}
