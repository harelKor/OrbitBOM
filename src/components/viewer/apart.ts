// "Take it apart" on the model (Harel, 2026-12-29; the window is components/assembly/apart/): parts slide
// out along their way and are gone, and slide back when that is undone. What is gone is left out at once
// (visibility.ts) and a stand-in for each copy does the moving, so the next tap never waits for the last.
import * as THREE from "three";
import type { V3 } from "@/lib/assembly/guide";
import { EDGE, FOCUS, PLAIN, srgb } from "./paint";
import type { Stage } from "./stage";
import type { PartMesh } from "./types";
import type { Visibility } from "./visibility";

// Copies and their way out of their place: points in mm, from the place outwards.
export type Way = { copies: readonly string[]; out: readonly V3[] };
export type ApartTools = {
  // What is gone now. `out`: these go this moment, one way after the other; `back`: these come back.
  apartShow: (gone: readonly string[], move?: { out?: readonly Way[]; back?: readonly Way[] }) => void;
  apartPeek: (keys: readonly string[] | null) => void; // gone ones shown where they belong, see-through
  apartThrough: (keys: readonly string[]) => void; // the pointer goes through these to what is behind them
};

const SCREW_MS = 420;
const PART_MS = 680;
const ROW_MS = 260; // one way's copies start within this
const BETWEEN_MS = 170; // from one way to the next
const FADE = 0.55; // it starts to fade this far out

type Actor = { key: string; node: THREE.Group; home: THREE.Matrix4; path: THREE.Vector3[]; look: THREE.MeshStandardMaterial; line: THREE.LineBasicMaterial; t: number; to: 0 | 1; wait: number; long: number };

export function createApart(stage: Stage, meshes: PartMesh[], vis: Visibility): { tools: ApartTools; through: () => ReadonlySet<string>; dispose: () => void } {
  const layer = new THREE.Group();
  const shade = new THREE.Group();
  stage.root.add(layer, shade);
  const peekLook = new THREE.MeshBasicMaterial({ color: FOCUS, transparent: true, opacity: 0.4, depthTest: false, depthWrite: false });
  const actors = new Map<string, Actor>();
  const borders = new Map<THREE.InstancedMesh, THREE.BufferGeometry | null>();
  let gone: readonly string[] = [];
  let through: ReadonlySet<string> = new Set();
  let frame = 0;
  let last = 0;

  const placesOf = (keys: Iterable<string>) => {
    const want = new Set(keys);
    const out = new Map<string, { m: number; at: THREE.Matrix4 }>();
    meshes.forEach(({ keys: ks, sketch }, m) => !sketch && ks.forEach((k, i) => want.has(k) && out.set(k, { m, at: vis.place(m, i, new THREE.Matrix4()) })));
    return out;
  };
  const bordersOf = (mesh: THREE.InstancedMesh) => {
    if (!borders.has(mesh)) {
      const segs = mesh.children.find((c) => (c as THREE.LineSegments).isLineSegments) as THREE.LineSegments | undefined;
      const g = segs ? new THREE.BufferGeometry().setAttribute("position", segs.geometry.getAttribute("position")) : null;
      borders.set(mesh, g);
    }
    return borders.get(mesh)!;
  };
  const drop = (a: Actor) => {
    layer.remove(a.node);
    a.look.dispose();
    a.line.dispose();
    actors.delete(a.key);
  };
  const make = (key: string, at: { m: number; at: THREE.Matrix4 }, out: readonly V3[], t: number): Actor => {
    const { mesh, look } = meshes[at.m];
    // As the part itself is drawn, so nothing changes the moment it starts to move.
    const skin = (mesh.material as THREE.MeshStandardMaterial).clone();
    skin.color.copy(look ? srgb(look.color) : new THREE.Color(PLAIN));
    skin.transparent = true;
    const line = new THREE.LineBasicMaterial({ color: EDGE, transparent: true, opacity: 0.85 });
    const node = new THREE.Group();
    node.matrixAutoUpdate = false;
    node.add(new THREE.Mesh(mesh.geometry, skin));
    const g = bordersOf(mesh);
    if (g) node.add(new THREE.LineSegments(g, line));
    node.traverse((o) => (o.raycast = () => {}));
    layer.add(node);
    return { key, node, home: at.at, path: [new THREE.Vector3(), ...out.map((p) => new THREE.Vector3(...p).divideScalar(1000))], look: skin, line, t, to: 1, wait: 0, long: PART_MS };
  };
  const shift = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const put = (a: Actor) => {
    // Off quickly and easing away, by how long each stretch of the way is.
    const k = a.t * a.t * (3 - 2 * a.t);
    const lens = a.path.slice(1).map((p, i) => p.distanceTo(a.path[i]));
    let left = k * lens.reduce((n, l) => n + l, 0);
    let i = 0;
    while (i < lens.length - 1 && left > lens[i]) left -= lens[i++];
    if (lens.length) at.copy(a.path[i]).lerp(a.path[i + 1], lens[i] ? Math.min(1, left / lens[i]) : 0);
    else at.set(0, 0, 0);
    a.node.matrix.multiplyMatrices(shift.makeTranslation(at), a.home);
    a.node.matrixWorldNeedsUpdate = true;
    const seen = k < FADE ? 1 : 1 - (k - FADE) / (1 - FADE);
    a.look.opacity = seen;
    a.look.depthWrite = seen > 0.5;
    a.line.opacity = 0.85 * seen;
  };
  // Those on their way back stay left out till they are home: the stand-in is what's seen.
  const leave = () => vis.tools.leaveOut([...gone, ...[...actors.values()].flatMap((a) => (a.to === 0 ? [a.key] : []))]);
  const step = (now: number) => {
    const by = last ? Math.min(50, now - last) : 16;
    last = now;
    let home = false;
    for (const a of [...actors.values()]) {
      if (a.wait > 0) {
        a.wait -= by;
        continue;
      }
      a.t = Math.min(1, Math.max(0, a.t + ((a.to ? 1 : -1) * by) / a.long));
      if (a.t !== a.to) put(a);
      else {
        drop(a);
        home ||= a.to === 0;
      }
    }
    stage.batch(() => {
      if (home) leave();
      stage.render();
    });
    if (actors.size) frame = requestAnimationFrame(step);
    else frame = last = 0;
  };
  const go = (ways: readonly Way[], to: 0 | 1) => {
    const places = placesOf(ways.flatMap((w) => w.copies));
    let wait = 0;
    for (const w of ways) {
      const each = w.copies.length > 1 ? Math.min(45, ROW_MS / (w.copies.length - 1)) : 0;
      const long = w === (to ? ways.at(-1) : ways[0]) ? PART_MS : SCREW_MS;
      w.copies.forEach((key, i) => {
        const p = places.get(key);
        if (!p || !w.out.length) return;
        // Turned round half way: on from where it is.
        const was = actors.get(key);
        const a = was ?? make(key, p, w.out, to ? 0 : 1);
        Object.assign(a, { to, long, wait: was ? 0 : wait + i * each });
        actors.set(key, a);
        put(a);
      });
      wait += each * (w.copies.length - 1) + BETWEEN_MS;
    }
    if (actors.size && !frame) frame = requestAnimationFrame(step);
  };

  const tools: ApartTools = {
    apartShow: (now, { out = [], back = [] } = {}) =>
      stage.batch(() => {
        gone = now;
        const off = new Set(now);
        // One gone some other way since (a list looked at from inside a sub-assembly) has no stand-in to finish.
        for (const a of [...actors.values()]) if (off.has(a.key) !== (a.to === 1)) drop(a);
        go(out, 1);
        go(back, 0);
        leave();
        stage.render();
      }),
    apartPeek: (keys) => {
      shade.clear();
      for (const [, p] of placesOf(keys ?? [])) {
        const m = new THREE.Mesh(meshes[p.m].mesh.geometry, peekLook);
        m.matrixAutoUpdate = false;
        m.matrix.copy(p.at);
        m.renderOrder = 11;
        m.raycast = () => {};
        shade.add(m);
      }
      stage.render();
    },
    apartThrough: (keys) => void (through = new Set(keys)),
  };
  return {
    tools,
    through: () => through,
    dispose: () => {
      cancelAnimationFrame(frame);
      for (const a of [...actors.values()]) drop(a);
      borders.forEach((g) => g?.dispose());
      peekLook.dispose();
    },
  };
}
