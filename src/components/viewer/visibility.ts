// What's drawn: parts hidden with Y or Hide (each copy on its own), Isolate (only some parts, the
// others as see-through ghosts or hidden), parts made see-through, and subsystems hidden by the page.
import * as THREE from "three";
import { createGhostLook, laterReach } from "./ghosts";
import type { Looks } from "./paint";
import type { Gone, PartMesh } from "./types";

const GONE = new THREE.Matrix4().makeScale(0, 0, 0); // a hidden instance: drawn at no size, never hit
const CLEAR_OPACITY = 0.3; // "Make transparent"

// What's hidden, isolated and see-through, in a form that survives a reload (S6's saved views): a
// hidden copy is its part key and where it sits (assembly metres), so it's found again even if the
// meshes load in another order.
export type VisibilityState = {
  hidden: { key: string; at: [number, number, number] }[];
  isolated: string[] | null;
  ghost: number; // isolate's ghost slider, 0 (none) to 1: how far round the isolated parts the others show see-through
  clear: string[]; // parts made see-through
  sketches?: boolean; // Geometry sketches shown (Shift+H); left out when the model has none
};

export type VisibilityTools = {
  hideKey: (key: string) => void; // every copy of the part
  hideKeys: (keys: readonly string[]) => void; // several at once
  // Onshape's Hide other instances / Show other instances: the part's other copies than this one.
  hideOthers: (g: Gone) => void;
  showOthers: (g: Gone) => void;
  // Show only these parts (all copies); the others are hidden, or see-through ghosts near them with
  // `ghost` above 0 (the slider, ghosts.ts).
  isolate: (keys: string[] | null, opts?: { ghost?: number }) => void;
  ghosts: () => number;
  setGhosts: (s: number) => void; // the slider moved: no rebuild unless ghosts start or stop
  // Every change of the ghost value (the slider, Isolate, a view put back): the isolate popup and
  // the page's `#v=` view keep in step with it. Returns the unsubscribe.
  watchGhosts: (f: (s: number) => void) => () => void;
  showAll: () => void; // every hidden copy back, and Isolate ended
  // An assembly step's parts that aren't there yet: not drawn, and unlike parts hidden by hand never outlined
  // under the mouse nor brought back by Show all (Harel, 2026-12-26). Replaces the ones left out before.
  leaveOut: (keys: readonly string[]) => void;
  anyLeftOut: () => boolean;
  // Those drawn as ghosts round what is there: the slider, 0 to 1 (1: solid, drawn as
  // the parts they are; Harel, 2026-12-26), or null with its window closed.
  setLeftOutGhosts: (s: number | null) => void;
  watchLeftOutGhosts: (f: (s: number | null) => void) => () => void;
  // All of them drawn alike as a blue plan, no slider: the robot filling in (Harel, 2027-01-01).
  planLeftOut: (on: boolean) => void;
  setClear: (keys: string[], clear: boolean) => void; // Make transparent / Make opaque
  isClear: (key: string) => boolean;
  zoomTo: (keys: string[], room?: number) => void; // frame these parts' shown copies; `room` leaves that much of their size around them
  // Geometry sketches (sketches.ts) on or off, like Onshape's Shift+H (Harel, 2026-11-12).
  showSketches: (on: boolean) => void;
  sketchesShown: () => boolean;
  hasSketches: () => boolean;
  visibilityState: () => VisibilityState;
  setVisibilityState: (s: VisibilityState) => void;
};

export type Visibility = {
  hideOne: (g: Gone) => void;
  show: (back: Gone[]) => void;
  gone: () => Gone[]; // oldest first
  byHand: () => Gone[]; // the same without the parts left out
  skipHidden: () => void; // before each frame: what was added to a wholly hidden mesh meanwhile is skipped too
  holdGhosts: (hold: boolean) => void; // a picture being taken has none of the left-out ghosts
  hideGroups: (hidden: Set<number>) => void;
  shownBox: () => THREE.Box3; // what's drawn now, for Fit and the views
  // The hidden copy nearest along the ray (even behind a shown part), and its kept placement.
  hiddenAt: (ray: THREE.Raycaster) => { g: Gone; at: THREE.Matrix4 } | null;
  isolated: () => { keys: string[]; ghost: number } | null;
  repaint: () => void; // the paint just set every mesh's material: put see-through parts back
  // A copy's place (its kept one while hidden), and moving it there (motion.ts: explode, Move).
  place: (m: number, i: number, out: THREE.Matrix4) => THREE.Matrix4;
  setPlace: (m: number, i: number, at: THREE.Matrix4) => void;
  tools: VisibilityTools;
  dispose: () => void;
};

export function createVisibility(
  meshes: PartMesh[],
  root: THREE.Object3D,
  looks: Looks,
  on: {
    changed: () => void; // anything shown or hidden: redraw what depends on it (the selection)
    hidden: (gone: Gone[]) => void; // the list of hidden copies changed
    isolated: (keys: string[] | null) => void; // Isolate turned on, changed or ended
    sketches?: (shown: boolean) => void; // Geometry sketches turned on or off
    hoverOff: () => void; // a copy was hidden: drop the hover wash
    fit: (box: THREE.Box3) => void;
    keepView: () => void; // Isolate turned on or off: the camera stays put
  },
): Visibility {
  // Hidden instances keep their place here and are drawn at no size meanwhile.
  const kept = new Map<string, THREE.Matrix4>();
  let goneList: Gone[] = [];
  // A mesh with every copy hidden is left out of the drawing: at no size it still cost the graphics chip
  // all its triangles, lines and silhouette every frame, and an assembly step hides most of its system.
  // By layers, as `visible` says whether its subsystem is shown. At once, since rays skip it as well.
  const goneIn = new Map<number, number>(); // mesh → how many of its copies are hidden
  const count = (m: number, by: number) => {
    const { mesh, keys } = meshes[m];
    const was = goneIn.get(m) ?? 0;
    goneIn.set(m, was + by);
    if (was + by === keys.length) mesh.traverse((o) => o.layers.disableAll());
    else if (was === keys.length) mesh.traverse((o) => o.layers.set(0));
  };
  // Silhouettes, and a section's caps and outlines, are added under their mesh later.
  const skipHidden = () =>
    goneIn.forEach((n, m) => {
      const { mesh, keys } = meshes[m];
      if (n === keys.length) for (const o of mesh.children) o.layers.disableAll();
    });
  const hideQuiet = (g: Gone) => {
    const id = `${g.m}:${g.i}`;
    if (kept.has(id)) return false;
    const { mesh } = meshes[g.m];
    const was = new THREE.Matrix4();
    mesh.getMatrixAt(g.i, was);
    kept.set(id, was);
    mesh.setMatrixAt(g.i, GONE);
    mesh.instanceMatrix.needsUpdate = true;
    count(g.m, 1);
    goneList = [...goneList, g];
    return true;
  };
  const hideMany = (gs: Gone[]) => {
    let any = false;
    for (const g of gs) any = hideQuiet(g) || any;
    if (!any) return;
    on.hidden(goneList);
    on.hoverOff();
    on.changed();
  };
  const hideOne = (g: Gone) => hideMany([g]);
  const show = (back: Gone[]) => {
    for (const g of back) {
      const id = `${g.m}:${g.i}`;
      const was = kept.get(id);
      if (!was) continue;
      meshes[g.m].mesh.setMatrixAt(g.i, was);
      meshes[g.m].mesh.instanceMatrix.needsUpdate = true;
      kept.delete(id);
      count(g.m, -1);
    }
    goneList = goneList.filter((g) => kept.has(`${g.m}:${g.i}`));
    on.hidden(goneList);
    on.hoverOff();
    on.changed();
  };
  const shownBox = () => {
    const box = new THREE.Box3();
    for (const { mesh } of meshes) if (mesh.visible) box.expandByObject(mesh);
    return box;
  };
  // A part's every copy hidden (the touch way to Y).
  const hideKeys = (want: readonly string[]) => {
    const set = new Set(want);
    const gs: Gone[] = [];
    meshes.forEach(({ keys }, m) => keys.forEach((key, i) => set.has(key) && gs.push({ m, i, key })));
    hideMany(gs);
  };
  const hideKey = (key: string) => hideKeys([key]);

  const hideOthers = (g: Gone) => {
    const gs: Gone[] = [];
    meshes.forEach(({ keys }, m) => keys.forEach((k, i) => k === g.key && !(m === g.m && i === g.i) && gs.push({ m, i, key: k })));
    hideMany(gs);
  };
  const showOthers = (g: Gone) => show(goneList.filter((x) => x.key === g.key && !(x.m === g.m && x.i === g.i)));

  let leftOut = new Set<string>();
  let leftGhost: number | null = null;
  let held = false;
  const byHand = () => (leftOut.size ? goneList.filter((g) => !leftOut.has(g.key)) : goneList);

  // Shift+Y: the hidden copies tested at their kept places, one throwaway mesh each, through
  // intersectObject (so a BVH on the geometry speeds it up too).
  const probe = new THREE.Mesh();
  probe.matrixAutoUpdate = false;
  const hiddenAt = (ray: THREE.Raycaster) => {
    let best: { g: Gone; at: THREE.Matrix4; d: number } | null = null;
    for (const g of byHand()) {
      const { mesh } = meshes[g.m];
      const at = kept.get(`${g.m}:${g.i}`);
      if (!at || !mesh.visible) continue;
      probe.geometry = mesh.geometry;
      probe.matrixWorld.multiplyMatrices(mesh.matrixWorld, at);
      const [hit] = ray.intersectObject(probe, false);
      if (hit && (!best || hit.distance < best.d)) best = { g, at, d: hit.distance };
    }
    return best && { g: best.g, at: best.at };
  };

  // Isolate: the parts left out are hidden, and drawn again as ghosts (ghosts.ts: see-through,
  // fading out with the distance from the isolated parts) by a second instanced mesh sharing their
  // matrices, so a copy hidden with Y stays hidden there too. Ghosts are never picked.
  let isolated: Set<string> | null = null;
  // The ghost slider: 0 = no ghosts, where Isolate starts, like Onshape's (Harel, 2026-11-11/13).
  let ghost = 0;
  const ghostLook = createGhostLook();
  let groupsHidden = new Set<number>();
  let sketchesOn = true;
  const ghosts = new THREE.Group();
  root.add(ghosts);
  const leftGhosts = new THREE.Group();
  root.add(leftGhosts);
  const clearLeftGhosts = () => {
    leftGhosts.children.forEach((c) => (c as THREE.InstancedMesh).dispose()); // their places are their own, unlike Isolate's
    leftGhosts.clear();
  };
  const drawLeftGhosts = () => {
    clearLeftGhosts();
    if (leftOut.size) {
      if (leftGhost === 1 && !held) {
        const back = goneList.filter((g) => leftOut.has(g.key));
        if (back.length) show(back);
      } else hideKeys([...leftOut]);
    }
    if ((!plan && (!leftGhost || leftGhost === 1)) || held || isolated || !leftOut.size) return;
    const boxes: THREE.Box3[] = [];
    const at = new THREE.Matrix4();
    meshes.forEach(({ mesh, keys, sketch }, m) => {
      if (sketch || !mesh.visible) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const places: THREE.Matrix4[] = [];
      keys.forEach((k, i) => {
        const was = kept.get(`${m}:${i}`);
        if (was) return void (leftOut.has(k) && places.push(was));
        mesh.getMatrixAt(i, at);
        boxes.push(mesh.geometry.boundingBox!.clone().applyMatrix4(at.premultiply(mesh.matrixWorld)));
      });
      if (!places.length) return;
      const shade = new THREE.InstancedMesh(mesh.geometry, ghostLook.material, places.length);
      places.forEach((p, i) => shade.setMatrixAt(i, p));
      shade.frustumCulled = false;
      shade.raycast = () => {};
      leftGhosts.add(shade);
    });
    leftBoxes = boxes;
    if (plan) ghostLook.plan();
    else ghostLook.around(boxes, modelSize(), leftGhost!, laterReach);
  };
  let plan = false;
  const planLeftOut = (wanted: boolean) => {
    plan = wanted;
    drawLeftGhosts();
    on.changed();
  };
  let leftBoxes: THREE.Box3[] = [];
  const applyVisible = () => {
    ghosts.clear();
    for (const { mesh, g, keys, sketch } of meshes) {
      const inGroup = !groupsHidden.has(g);
      const picked = !!isolated && keys.some((k) => isolated!.has(k));
      // A sketch isolated by name shows even with the sketches off.
      mesh.visible = inGroup && (sketch ? picked || (sketchesOn && !isolated) : !isolated || picked);
      if (inGroup && !mesh.visible && ghost > 0 && !sketch) {
        const shade = new THREE.InstancedMesh(mesh.geometry, ghostLook.material, mesh.count);
        shade.instanceMatrix = mesh.instanceMatrix;
        shade.frustumCulled = false;
        shade.raycast = () => {};
        ghosts.add(shade);
      }
    }
    if (isolated && ghost > 0) ghostLook.around(isolatedBoxes(), modelSize(), ghost);
    drawLeftGhosts();
    on.changed();
  };
  // Each shown copy of an isolated part, as a box in world space: where the ghosts fade from.
  const isolatedBoxes = () => {
    const boxes: THREE.Box3[] = [];
    const at = new THREE.Matrix4();
    meshes.forEach(({ mesh, keys: ks, sketch }, m) => {
      if (!mesh.visible || sketch) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      ks.forEach((k, i) => {
        if (!isolated?.has(k) || kept.has(`${m}:${i}`)) return;
        mesh.getMatrixAt(i, at);
        boxes.push(mesh.geometry.boundingBox!.clone().applyMatrix4(at.premultiply(mesh.matrixWorld)));
      });
    });
    return boxes;
  };
  // The whole model's size (every mesh, isolated or not): the slider's full reach is a share of it.
  const modelSize = () => {
    const box = new THREE.Box3();
    for (const { mesh, sketch } of meshes) if (!sketch) box.expandByObject(mesh);
    return box.isEmpty() ? 1 : box.getSize(new THREE.Vector3()).length();
  };
  const ghostWatchers = new Set<(s: number) => void>();
  const ghostMoved = () => ghostWatchers.forEach((f) => f(ghost));
  const watchGhosts = (f: (s: number) => void) => {
    ghostWatchers.add(f);
    return () => void ghostWatchers.delete(f);
  };
  const setGhosts = (s: number) => {
    const next = Math.min(1, Math.max(0, s));
    const rebuild = next > 0 !== ghost > 0;
    ghost = next;
    ghostMoved();
    if (!isolated) return;
    if (rebuild) applyVisible();
    else if (ghost > 0) {
      ghostLook.around(isolatedBoxes(), modelSize(), ghost);
      on.changed();
    }
  };
  // Hiding a subsystem hides its meshes; the framing stays where it is.
  const hideGroups = (hidden: Set<number>) => {
    groupsHidden = hidden;
    applyVisible();
  };
  const isolate = (keys: string[] | null, opts?: { ghost?: number }) => {
    isolated = keys?.length ? new Set(keys) : null;
    ghost = Math.min(1, Math.max(0, opts?.ghost ?? 0));
    applyVisible();
    on.isolated(isolated && [...isolated]);
    ghostMoved();
    on.keepView();
  };
  const showAll = () => {
    if (byHand().length) show(byHand());
    if (isolated) isolate(null);
  };
  const leaveOut = (keys: readonly string[]) => {
    const back = goneList.filter((g) => leftOut.has(g.key));
    leftOut = new Set();
    if (back.length) show(back);
    hideKeys(keys);
    leftOut = new Set(keys);
    applyVisible();
  };
  const leftWatchers = new Set<(s: number | null) => void>();
  const setLeftOutGhosts = (s: number | null) => {
    const was = leftGhost;
    leftGhost = s === null ? null : Math.min(1, Math.max(0, s));
    const redraw = !was || !leftGhost || was === 1 || leftGhost === 1;
    if (redraw) drawLeftGhosts();
    else if (!isolated) ghostLook.around(leftBoxes, modelSize(), leftGhost!, laterReach);
    on.changed();
    leftWatchers.forEach((f) => f(leftGhost));
  };

  // Make transparent: the part's meshes get a see-through copy of whatever material the paint gave
  // them (so CAD / status colours stay), kept until Make opaque.
  const clear = new Set<string>();
  const clones = new Map<THREE.Material, THREE.Material>(); // painted → see-through
  const origin = new Map<THREE.Material, THREE.Material>(); // see-through → painted
  const seeThrough = (base: THREE.Material) => {
    let c = clones.get(base);
    if (!c) {
      c = base.clone();
      c.transparent = true;
      c.opacity = Math.min(base.opacity, CLEAR_OPACITY);
      c.depthWrite = false;
      clones.set(base, c);
      origin.set(c, base);
    }
    return c;
  };
  const applyClear = () => {
    for (const { mesh, keys, sketch } of meshes) {
      if (sketch) continue;
      const cur = mesh.material as THREE.Material;
      const base = origin.get(cur) ?? cur;
      mesh.material = base !== looks.ghost && keys.some((k) => clear.has(k)) ? seeThrough(base) : base;
    }
    on.changed();
  };
  const setClear = (keys: string[], see: boolean) => {
    for (const k of keys) {
      if (see) clear.add(k);
      else clear.delete(k);
    }
    applyClear();
  };

  // Zoom to: the box of the parts' shown copies.
  const zoomTo = (keys: string[], room = 0) => {
    const want = new Set(keys);
    const box = new THREE.Box3();
    const all = new THREE.Box3(); // room never goes past the model: copies all over it are framed as the whole
    const piece = new THREE.Box3();
    const at = new THREE.Matrix4();
    meshes.forEach(({ mesh, keys: ks }, m) => {
      if (!mesh.visible && !room) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      ks.forEach((k, i) => {
        const mine = mesh.visible && want.has(k) && !kept.has(`${m}:${i}`);
        if (!mine && !room) return;
        mesh.getMatrixAt(i, at);
        piece.copy(mesh.geometry.boundingBox!).applyMatrix4(at.premultiply(mesh.matrixWorld));
        if (mine) box.union(piece);
        all.union(piece);
      });
    });
    if (box.isEmpty()) return;
    if (room) box.expandByScalar(box.getSize(new THREE.Vector3()).length() * room).intersect(all);
    on.fit(box);
  };

  const visibilityState = (): VisibilityState => ({
    hidden: goneList.map((g) => {
      const p = new THREE.Vector3().setFromMatrixPosition(kept.get(`${g.m}:${g.i}`)!);
      return { key: g.key, at: [p.x, p.y, p.z] };
    }),
    isolated: isolated && [...isolated],
    ghost,
    clear: [...clear],
    ...(hasSketches() ? { sketches: sketchesOn } : {}),
  });
  // Each saved hidden copy: the copy of that part nearest to where it was (within 1 mm).
  const setVisibilityState = (s: VisibilityState) => {
    if (goneList.length) show(goneList);
    const gs: Gone[] = [];
    const at = new THREE.Matrix4();
    const p = new THREE.Vector3();
    for (const h of s.hidden) {
      let best: Gone | null = null;
      let bestD = 0.001;
      meshes.forEach(({ mesh, keys }, m) =>
        keys.forEach((k, i) => {
          if (k !== h.key) return;
          mesh.getMatrixAt(i, at);
          const d = p.setFromMatrixPosition(at).distanceTo(new THREE.Vector3(...h.at));
          if (d <= bestD && !gs.some((g) => g.m === m && g.i === i)) [best, bestD] = [{ m, i, key: k }, d];
        }),
      );
      if (best) gs.push(best);
    }
    hideMany(gs);
    clear.clear();
    s.clear.forEach((k) => clear.add(k));
    applyClear();
    // Parts this model doesn't have (a view from the season's other robot, or an older one) are left out:
    // isolating only those would show nothing.
    const has = new Set(meshes.flatMap((pm) => pm.keys));
    const found = s.isolated?.filter((k) => has.has(k)) ?? [];
    isolated = found.length ? new Set(found) : null;
    ghost = Math.min(1, Math.max(0, s.ghost));
    if (s.sketches !== undefined && sketchesOn !== s.sketches) {
      sketchesOn = s.sketches;
      on.sketches?.(sketchesOn);
    }
    applyVisible();
    on.isolated(isolated && [...isolated]);
    ghostMoved();
  };

  const hasSketches = () => meshes.some((pm) => !!pm.sketch);
  const showSketches = (shown: boolean) => {
    if (sketchesOn === shown) return;
    sketchesOn = shown;
    applyVisible();
    on.sketches?.(shown);
  };

  return {
    hideOne,
    show,
    gone: () => goneList,
    byHand,
    skipHidden,
    holdGhosts: (hold) => {
      held = hold;
      drawLeftGhosts();
    },
    hideGroups,
    shownBox,
    hiddenAt,
    isolated: () => (isolated ? { keys: [...isolated], ghost } : null),
    repaint: applyClear,
    place: (m, i, out) => {
      const was = kept.get(`${m}:${i}`);
      return was ? out.copy(was) : (meshes[m].mesh.getMatrixAt(i, out), out);
    },
    setPlace: (m, i, at) => {
      const was = kept.get(`${m}:${i}`);
      if (was) was.copy(at);
      else meshes[m].mesh.setMatrixAt(i, at);
    },
    tools: { hideKey, hideKeys, hideOthers, showOthers, isolate, ghosts: () => ghost, setGhosts, watchGhosts, showAll, leaveOut, anyLeftOut: () => leftOut.size > 0 && !plan, setLeftOutGhosts, planLeftOut, watchLeftOutGhosts: (f) => {
      leftWatchers.add(f);
      return () => void leftWatchers.delete(f);
    }, setClear, isClear: (k) => clear.has(k), zoomTo, visibilityState, setVisibilityState, showSketches, sketchesShown: () => sketchesOn, hasSketches },
    // Ghosts share their mesh's matrices: only dropped, never disposed (that would free the
    // shared buffer).
    dispose: () => {
      ghosts.clear();
      clearLeftGhosts();
      leftWatchers.clear();
      ghostWatchers.clear();
      ghostLook.dispose();
      clones.forEach((c) => c.dispose());
    },
  };
}
