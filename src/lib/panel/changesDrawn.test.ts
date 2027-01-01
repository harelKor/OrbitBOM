import { describe, expect, it } from "vitest";
import { partKey } from "@/lib/onshape/bom";
import { counts, drawnChanges, itemsOf, modelKeyOf, pairItems, type Change, type Copy } from "./changesDrawn";

const at = (x: number) => [1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const copy = (key: string, x: number, more: Partial<Copy> = {}): Copy => ({ key, name: key, t: at(x), shape: `${key}@now`, ...more });
const was = (key: string, x: number): Copy => copy(key, x, { shape: `${key}@old` });
const change = (key: string, more: Partial<Change> = {}): Change => ({ id: key, key, name: key, change: "modified", geometry: false, ...more });

describe("drawnChanges", () => {
  it("gives each copy what happened to it", () => {
    const old = [was("plate", 0), was("tube", 1), was("gone", 2), was("same", 3), was("slid", 4)];
    const now = [copy("plate", 0), copy("new", 5), copy("same", 3), copy("slid", 4.1), copy("tube", 1)];
    const d = drawnChanges(old, now, [change("plate", { geometry: true }), change("new", { change: "added" }), change("gone", { change: "removed" }), change("slid")]);
    expect(counts(d)).toEqual({ added: 1, changed: 1, moved: 1, removed: 1 });
    expect(d.find((x) => x.copy.key === "gone")).toMatchObject({ side: "old", role: "removed" });
    expect(d.filter((x) => x.copy.key === "same")).toEqual([{ copy: now[2], side: "now", role: null, id: null }]);
  });
  it("shows only the copies added or taken off when the amount changes", () => {
    const more = drawnChanges([was("screw", 1), was("screw", 2)], [copy("screw", 2), copy("screw", 1), copy("screw", 3)], [change("screw")]);
    expect(more.filter((d) => d.role).map((d) => [d.role, d.copy.t[3]])).toEqual([["added", 3]]);
    const fewer = drawnChanges([was("screw", 1), was("screw", 2)], [copy("screw", 2)], [change("screw")]);
    expect(fewer.filter((d) => d.role).map((d) => [d.role, d.copy.t[3]])).toEqual([["removed", 1]]);
  });
  it("tells lengths of a screw that share a key apart by name", () => {
    const now = [copy("s", 1, { name: "M5x10 <1>" }), copy("s", 2, { name: "M5x12 <4>" })];
    const d = drawnChanges([], now, [change("s", { id: "a", name: "M5x10", change: "added" }), change("s", { id: "b", name: "M5x12", change: "added" })]);
    expect(d.map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("colours nothing when everything moved as one", () => {
    expect(drawnChanges([was("a", 0)], [copy("a", 1)], [change("a")], true).map((d) => d.role)).toEqual([null]);
  });
});

describe("itemsOf", () => {
  const d = drawnChanges([was("plate", 0), was("b", 1)], [copy("plate", 0), copy("b", 1)], [change("plate", { geometry: true })]);
  it("keeps the old shape out until its change is open, then fades between them", () => {
    expect(itemsOf(d, { open: null, mix: 1 }).map((i) => i.shape)).toEqual(["plate@now", "b@now"]);
    const old = (mix: number) => itemsOf(d, { open: "plate", mix }).find((i) => i.shape === "plate@old");
    expect(old(1)).toBeUndefined();
    expect(old(0)).toMatchObject({ alpha: 0.95 });
  });
  it("hides what's behind the parts nothing happened to", () => expect(itemsOf(d, { open: null, mix: 1 })[1]).toEqual({ shape: "b@now", t: at(1), mask: true }));
  it("shows an interference's two parts", () => expect(pairItems(d, "plate", "b").filter((i) => !("mask" in i)).length).toBe(2));
});

it("finds a BOM change's part in the 3D model", () => {
  expect(modelKeyOf(partKey({ sourceDid: "d", sourceEid: "e", onshapePartId: "JND", onshapeName: "Adapter: 8mm | long" }))).toBe("d:e:JND");
});
