// The maths of "Take it apart" off the page's thread: which screws hold a part, its way out and what is in
// the way (lib/assembly/apartPlan.ts). Two of these run (apartClient.ts): one answers taps, the other does
// what can wait, and works out what touches what whenever nobody asks it anything.
import * as THREE from "three";
import { MeshBVH, type SerializedBVH } from "three-mesh-bvh";
import type { TakeMove } from "@/lib/assembly/apart";
import { holdsOf, makePlanner, type Plan } from "@/lib/assembly/apartPlan";
import { makeBuild } from "@/lib/assembly/check";
import type { V3 } from "@/lib/assembly/guide";
import { contacts, type Inst } from "@/lib/check/connections";
import { giveCylinders, type Cyl } from "@/lib/check/features";

type P3 = { x: number; y: number; z: number };
export type FlatCyl = Omit<Cyl, "a" | "b"> & { a: P3; b: P3 }; // vectors arrive as plain numbers
export type ApartShape = { positions: Float32Array; index: Uint32Array; bvh: ArrayBuffer[]; cyls: FlatCyl[] };
// Copies are places in the list sent with `open`.
export type ApartAsk =
  | { kind: "open"; shapes: ApartShape[]; copies: { name: string; shape: number; at: number[] }[]; touching: boolean }
  | { kind: "plan"; parts: number[]; there: number[]; screws: boolean }
  | { kind: "others"; copies: number[]; there: number[] }
  | { kind: "bunch"; parts: number[]; there: number[] }
  | { kind: "swap"; first: number[]; then: TakeMove<number>[]; after: number[] }
  | { kind: "look"; parts: number[]; there: number[]; out: V3 | null; from: V3 };
export type ApartReply =
  | { id: number; kind: "held"; screws: number[] } // before the rest of a plan's answer
  | { id: number; kind: "done"; answer: unknown }
  | { id: number; kind: "failed" }
  | { id: 0; kind: "touching"; pairs: [number, number][] };
export type ApartAnswers = { open: null; plan: Plan; others: Plan; bunch: number[]; swap: number | null; look: V3 };

const post = (m: ApartReply) => (self as unknown as Worker).postMessage(m);
let planner: ReturnType<typeof makePlanner> | null = null;
let asked = 0; // when something was last asked

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function touch(list: Inst[], boxes: THREE.Box3[]) {
  let slice = performance.now();
  const pause = async () => {
    if (performance.now() - slice < 12) return;
    do await sleep(performance.now() - asked < 700 ? 150 : 0);
    while (performance.now() - asked < 700);
    slice = performance.now();
  };
  post({ id: 0, kind: "touching", pairs: await contacts(list, boxes, { pause }) });
}

function open({ shapes, copies, touching }: Extract<ApartAsk, { kind: "open" }>) {
  const vec = (p: P3) => new THREE.Vector3(p.x, p.y, p.z);
  const geometries = shapes.map((s) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(s.positions, 3));
    g.setIndex(new THREE.BufferAttribute(s.index, 1));
    g.boundsTree = MeshBVH.deserialize({ version: 1, roots: s.bvh, index: s.index, indirectBuffer: null } as SerializedBVH, g, { setIndex: false });
    giveCylinders(g, s.cyls.map((c) => ({ ...c, a: vec(c.a), b: vec(c.b) })));
    return g;
  });
  const list = copies.map((c, i): Inst => ({ key: String(i), name: c.name, geometry: geometries[c.shape], matrix: new THREE.Matrix4().fromArray(c.at) }));
  const build = makeBuild(list);
  planner = makePlanner(list, build, holdsOf(list, build.boxes));
  if (touching) void touch(list, build.boxes);
  return null;
}

self.onmessage = (e: MessageEvent<ApartAsk & { id: number }>) => {
  const q = e.data;
  asked = performance.now();
  try {
    if (q.kind === "open") return post({ id: q.id, kind: "done", answer: open(q) });
    const p = planner!;
    const answer = (): unknown => {
      switch (q.kind) {
        case "plan": {
          const there = new Set(q.there);
          if (q.screws) post({ id: q.id, kind: "held", screws: p.holding(q.parts, there).map((h) => h.screw) });
          return p.plan(q.parts, there, q.screws);
        }
        case "others":
          return p.others(q.copies, new Set(q.there));
        case "bunch":
          return p.bunch(q.parts, new Set(q.there));
        case "swap":
          return p.swap(q.first, q.then, q.after);
        case "look":
          return p.look(q.parts, q.there, q.out, q.from);
      }
    };
    post({ id: q.id, kind: "done", answer: answer() });
  } catch {
    post({ id: q.id, kind: "failed" });
  }
  asked = performance.now();
};
