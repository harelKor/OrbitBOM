import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Looks } from "./paint";
import type { Gone, PartMesh } from "./types";
import { createVisibility } from "./visibility";

// Two 10 cm cubes of part "a" at x = 0 and x = 1 m, and one of part "b" at x = 2 m, all on the
// x axis; looking down -z from z = 5 at x = 0 meets a's first copy.
function scene() {
  const root = new THREE.Group();
  const geometry = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  const mk = (xs: number[], key: string, g: number): PartMesh => {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial(), xs.length);
    xs.forEach((x, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0)));
    root.add(mesh);
    return { mesh, keys: xs.map(() => key), g };
  };
  const meshes = [mk([0, 1], "a", 0), mk([2], "b", 1)];
  root.updateMatrixWorld(true);
  const looks = { ghost: new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.14 }) } as Looks;
  const log = { hidden: [] as Gone[], isolated: undefined as string[] | null | undefined, fit: 0, kept: 0 };
  const v = createVisibility(meshes, root, looks, {
    changed: () => {},
    hidden: (g) => (log.hidden = g),
    isolated: (k) => (log.isolated = k),
    hoverOff: () => {},
    fit: () => log.fit++,
    keepView: () => log.kept++,
  });
  const ray = (x: number) => {
    const r = new THREE.Raycaster();
    r.set(new THREE.Vector3(x, 0, 5), new THREE.Vector3(0, 0, -1));
    return r;
  };
  return { v, meshes, root, ray, log };
}

describe("visibility", () => {
  it("keeps the parts left out of a step away from the mouse and Show all, and draws them as ghosts when asked", () => {
    const { v, root, ray } = scene();
    v.tools.leaveOut(["b"]);
    v.hideOne({ m: 0, i: 1, key: "a" });
    expect(v.hiddenAt(ray(2))).toBeNull();
    expect(v.hiddenAt(ray(1))?.g.key).toBe("a");
    v.tools.showAll();
    expect(v.gone().map((g) => g.key)).toEqual(["b"]);
    const drawn = () => root.children.filter((c) => c.type === "Group").reduce((n, c) => n + c.children.length, 0);
    expect(drawn()).toBe(0);
    v.tools.setLeftOutGhosts(0.5);
    expect(drawn()).toBe(1);
    v.holdGhosts(true);
    expect(drawn()).toBe(0);
    v.holdGhosts(false);
    v.tools.leaveOut(["a"]);
    expect(drawn()).toBe(1);
    // All the way: the parts themselves, but not in a picture being taken, and gone again below it.
    v.tools.setLeftOutGhosts(1);
    expect(drawn()).toBe(0);
    expect(v.gone()).toHaveLength(0);
    v.holdGhosts(true);
    expect(v.gone()).toHaveLength(2);
    v.holdGhosts(false);
    v.tools.leaveOut(["b"]);
    expect(v.gone()).toHaveLength(0);
    v.tools.setLeftOutGhosts(0.9);
    expect(v.gone().map((g) => g.key)).toEqual(["b"]);
    expect(drawn()).toBe(1);
    v.tools.setLeftOutGhosts(1);
    v.tools.setLeftOutGhosts(null);
    expect(v.gone().map((g) => g.key)).toEqual(["b"]);
    expect(drawn()).toBe(0);
    v.tools.leaveOut([]);
    expect(v.gone()).toHaveLength(0);
    // The blue plan of what isn't built yet needs no slider.
    v.tools.planLeftOut(true);
    v.tools.leaveOut(["b"]);
    expect(drawn()).toBe(1);
    v.tools.planLeftOut(false);
    expect(drawn()).toBe(0);
    v.tools.leaveOut([]);
  });

  it("leaves a mesh with every copy hidden out of the drawing, and only that one", () => {
    const { v, meshes, ray } = scene();
    const [a, b] = meshes.map((p) => p.mesh);
    const lines = new THREE.LineSegments();
    b.add(lines);
    const drawn = (o: THREE.Object3D) => o.layers.mask === 1;
    v.tools.leaveOut(["b"]);
    v.hideOne({ m: 0, i: 1, key: "a" });
    expect([a, b, lines].map(drawn)).toEqual([true, false, false]);
    expect(b.visible).toBe(true); // its subsystem is still shown: the box for Fit and the ghosts ask that
    const caps = new THREE.Mesh(); // added while it is hidden, as a section's are
    b.add(caps);
    v.skipHidden();
    expect([b, caps].map(drawn)).toEqual([false, false]);
    v.hideOne({ m: 0, i: 0, key: "a" });
    expect(drawn(a)).toBe(false);
    expect(v.hiddenAt(ray(1))?.g).toEqual({ m: 0, i: 1, key: "a" }); // still found under the mouse
    // Back at once, before any frame: rays test it as they did.
    v.show([{ m: 0, i: 1, key: "a" }]);
    expect(ray(1).intersectObject(a, false).length).toBeGreaterThan(0);
    expect(ray(0).intersectObject(a, false)).toHaveLength(0);
    v.tools.leaveOut([]);
    v.skipHidden();
    expect([a, b, lines, caps].map(drawn)).toEqual([true, true, true, true]);
    expect(ray(2).intersectObject(b, false).length).toBeGreaterThan(0);
  });

  it("finds the hidden copy under the pointer at its kept place (Shift+Y), and only there", () => {
    const { v, ray, log } = scene();
    v.hideOne({ m: 0, i: 1, key: "a" });
    expect(log.hidden).toHaveLength(1);
    expect(v.hiddenAt(ray(1))?.g).toEqual({ m: 0, i: 1, key: "a" });
    expect(v.hiddenAt(ray(0))).toBeNull(); // a shown copy there, nothing hidden
    v.show([v.hiddenAt(ray(1))!.g]);
    expect(log.hidden).toHaveLength(0);
    expect(v.hiddenAt(ray(1))).toBeNull();
  });

  it("isolates by hiding the rest, or with see-through ghosts of it", () => {
    const { v, meshes, root, log } = scene();
    v.tools.isolate(["b"]);
    expect(meshes.map((p) => p.mesh.visible)).toEqual([false, true]);
    expect(log.isolated).toEqual(["b"]);
    const ghosts = root.children.find((c) => c.type === "Group")!;
    expect(ghosts.children).toHaveLength(0);
    v.tools.isolate(["b"], { ghost: 0.5 });
    expect(ghosts.children).toHaveLength(1);
    expect((ghosts.children[0] as THREE.InstancedMesh).instanceMatrix).toBe(meshes[0].mesh.instanceMatrix);
    v.tools.showAll();
    expect(meshes.map((p) => p.mesh.visible)).toEqual([true, true]);
    expect(log.isolated).toBeNull();
    expect([log.fit, log.kept]).toEqual([0, 3]); // the camera never framed the parts anew
  });

  it("makes a part see-through and back, over whatever the paint gave it", () => {
    const { v, meshes } = scene();
    const painted = meshes[0].mesh.material as THREE.Material;
    v.tools.setClear(["a"], true);
    const clear = meshes[0].mesh.material as THREE.Material;
    expect(clear).not.toBe(painted);
    expect(clear.transparent && clear.opacity).toBeLessThan(1);
    expect(v.tools.isClear("a")).toBe(true);
    v.tools.setClear(["a"], false);
    expect(meshes[0].mesh.material).toBe(painted);
  });

  it("saves and restores what's hidden by part and place, not by mesh order", () => {
    const { v, log } = scene();
    v.hideOne({ m: 0, i: 1, key: "a" });
    v.tools.setClear(["b"], true);
    v.tools.isolate(["a", "b"]);
    const saved = JSON.parse(JSON.stringify(v.tools.visibilityState()));
    expect(saved.hidden).toEqual([{ key: "a", at: [1, 0, 0] }]);
    v.tools.showAll();
    v.tools.setClear(["b"], false);
    expect(log.hidden).toHaveLength(0);
    v.tools.setVisibilityState(saved);
    expect(log.hidden).toEqual([{ m: 0, i: 1, key: "a" }]);
    expect(v.tools.isClear("b")).toBe(true);
    expect(v.isolated()).toEqual({ keys: ["a", "b"], ghost: 0 });
  });

  it("puts back a view from the season's other robot with only the parts this one has", () => {
    const { v, log } = scene();
    const view = (isolated: string[]) => ({ hidden: [{ key: "gone", at: [1, 0, 0] as [number, number, number] }], isolated, ghost: 0, clear: [] });
    v.tools.setVisibilityState(view(["b", "gone"]));
    expect(v.isolated()?.keys).toEqual(["b"]);
    expect(log.hidden).toHaveLength(0);
    v.tools.setVisibilityState(view(["gone"])); // not an empty view
    expect(v.isolated()).toBeNull();
  });
});
