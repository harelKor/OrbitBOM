import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";
import { findClashes, type ClashInstance } from "./clash";
import { kg, newClashes, signedKg, touchedKeys, weightChange } from "./commit";
import type { Clash } from "./types";

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const at = (x: number) => [1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const clash = (a: string, b: string, more: Partial<Clash> = {}): Clash => ({ a, b, aName: a, bName: b, depthMm: 1, at: [0, 0, 0], copies: 1, expected: null, ...more });

describe("touchedKeys", () => {
  it("takes the check's parts, added ones and parts whose copies moved, not ones that stayed", () => {
    const old = [
      { k: "plate", t: I },
      { k: "tube", t: I },
      { k: "screw", t: at(0.01) },
      { k: "screw", t: at(0.02) },
    ];
    const now = [
      { k: "plate", t: I },
      { k: "tube", t: at(0.005) },
      { k: "screw", t: at(0.02) },
      { k: "screw", t: at(0.01) }, // the same copies in another order
      { k: "bracket", t: I },
    ];
    expect([...touchedKeys(old, now, ["plate"])].sort()).toEqual(["bracket", "plate", "tube"]);
    // Everything moved as one: only what the check lists can run into something new.
    expect([...touchedKeys(old, now, ["bracket"], true)]).toEqual(["bracket"]);
  });
});

describe("newClashes", () => {
  it("keeps overlaps with a touched part that the old model didn't have", () => {
    const now = [clash("a", "b"), clash("a", "c"), clash("x", "y"), clash("a", "s", { expected: "screw or insert" }), clash("a", "d")];
    const before = [clash("c", "a")]; // the same pair either way round
    const out = newClashes(now, before, new Set(["a"]), new Set(["a|d"]));
    expect(out.map((c) => `${c.a}|${c.b}`)).toEqual(["a|b"]);
  });
});

describe("weightChange", () => {
  it("weighs both models as the Design check does and says how many new parts were guessed", () => {
    const facts = { plate: { material: "6061 Aluminum", onshapeMaterial: null, printed: false, setG: null }, screw: { material: null, onshapeMaterial: null, printed: false, setG: 5 } };
    const old = [{ key: "plate", cm3: 100 }, { key: "screw", cm3: 1 }];
    const now = [{ key: "plate", cm3: 120 }, { key: "screw", cm3: 1 }, { key: "screw", cm3: 1 }, { key: "bracket", cm3: 10 }];
    const w = weightChange(old, now, {}, facts);
    expect(w.beforeG).toBe(275); // 100 × 2.7 + 5
    expect(w.afterG).toBe(324 + 10 + 27); // 120 × 2.7, two screws, a bracket guessed as aluminium
    expect(w.deltaG).toBe(w.afterG - w.beforeG);
    expect(w.guessed).toBe(1);
    expect(signedKg(w.deltaG)).toBe("+0.09 kg");
    expect(signedKg(-50)).toBe("−0.05 kg");
    expect(signedKg(2)).toBe("0 kg");
    expect(kg(31_240)).toBe("31.2 kg");
  });
});

describe("findClashes only", () => {
  const box = (key: string, x: number): ClashInstance => {
    const geometry = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    geometry.boundsTree = new MeshBVH(geometry);
    return { key, name: key, geometry, matrix: new THREE.Matrix4().makeTranslation(x, 0, 0), flat: () => true };
  };
  it("looks only at the pairs it allows", async () => {
    const list = [box("a", 0), box("b", 0.098), box("c", 0.196)];
    expect(await findClashes(list)).toHaveLength(2);
    const only = await findClashes(list, { only: (p, q) => p.key === "c" || q.key === "c" });
    expect(only.map((c) => `${c.a}|${c.b}`)).toEqual(["b|c"]);
  });
});
