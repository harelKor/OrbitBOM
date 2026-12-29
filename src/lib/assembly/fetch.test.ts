import { describe, expect, it } from "vitest";
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import type { Place } from "@/lib/inventory/places";
import { cropRound, fetchLines, fetchStops } from "./fetch";
import { makeReadiness } from "./ready";
import type { PartStock } from "./stock";
import { makeBook } from "./view";

const A = "0b5c2a4e-1111-4222-8333-944455556666";
const stock = (over: Partial<PartStock> = {}): PartStock => ({ have: 9, inStock: true, inRobot: 0, made: 0, status: "In Stock", where: { kind: "machine", name: "CNC", factory: false }, due: null, item: null, place: null, sent: false, ...over });
const part = (key: string, qty: number, st: PartStock, over: Partial<AssemblyPart> = {}): AssemblyPart => ({ key, id: `id-${key}`, systemId: A, name: key, number: null, qty, sub: null, cots: false, thumbUrl: null, stock: st, ...over });
let n = 0;
const step = (title: string, partKeys: string[], over: Partial<AssemblyStep> = {}): AssemblyStep => ({ id: title, systemId: A, subCode: null, position: n++, kind: "step", subRef: null, systemRef: null, title, body: "", critical: false, partKeys, stepRefs: [], camera: null, imageKey: null, imageUrl: null, tick: null, ...over });

function lines(parts: AssemblyPart[], steps: AssemblyStep[]) {
  const data: AssemblyData = { systems: [{ id: A, name: "Arm" }], parts, subs: [], steps };
  const book = makeBook(data);
  const ready = makeReadiness(book, data);
  return fetchLines(book, data, ready, ready.place({ systemId: A, sub: null }).now);
}

describe("what to fetch", () => {
  it("is one line for a part two steps take, ticked in both", () => {
    const l = lines([part("bolt", 8, stock({ place: "d1" })), part("plate", 1, stock())], [step("1", ["bolt#a", "bolt#b"]), step("2", ["bolt", "plate"])]);
    expect(l.map((x) => [x.part.key, x.copies, x.place])).toEqual([["bolt", 8, "d1"], ["plate", 1, null]]);
    expect(l[0].ticks).toEqual([{ key: "kit:1", id: "id-bolt:2" }, { key: "kit:2", id: "id-bolt:8" }]);
  });

  it("is one line for one shop item under two parts", () => {
    const l = lines([part("x", 2, stock({ item: "i", place: "d1" })), part("y", 3, stock({ item: "i", place: "d1" }))], [step("1", ["x"]), step("2", ["y"])]);
    expect(l.map((x) => x.copies)).toEqual([5]);
    const wheels = ["w1", "w2"].map((k) => part(k, 1, stock(), { cots: true, name: "Wheel 2in" }));
    const [w, ...more] = lines([...wheels, part("w3", 1, stock(), { name: "Wheel 2in" })], [step("1", ["w1", "w2", "w3"])]);
    expect([w.copies, w.ticks.map((t) => t.id), more.length]).toEqual([2, ["id-w1:1", "id-w2:1"], 1]); // a made part's name says nothing
  });

  it("leaves out what's in the robot already and what isn't here", () => {
    const l = lines([part("in", 2, stock({ have: 2, inRobot: 2 })), part("some", 3, stock({ have: 3, inRobot: 1 })), part("late", 1, stock({ have: 0 }))], [step("1", ["in", "some"]), step("2", ["late"])]);
    expect(l.map((x) => [x.part.key, x.copies])).toEqual([["some", 2]]);
  });

  it("asks a built step only for the copies CAD added", () => {
    const grown = part("plate", 4, stock({ have: 4, inRobot: 2 }), { amounts: [{ at: "2027-02-05T10:00:00Z", was: 2 }] });
    expect(lines([grown], [step("1", ["plate"], { tick: { by: "Noa", at: "2027-02-04T10:00:00Z" } })])).toMatchObject([{ copies: 2 }]);
  });
});

const places: Place[] = [
  { id: "z1", name: "Drawers", position: 0, imageUrl: "u", imageW: 1600, imageH: 1000 },
  { id: "z2", name: "Shelves", position: 1 },
  { id: "d2", name: "D2", parentId: "z1", kind: "drawer", position: 2, spotX: 0.9, spotY: 0.5, spotW: 0.1, spotH: 0.1 },
  { id: "d1", name: "D1", parentId: "z1", kind: "drawer", position: 1 },
];

it("walks zone by zone, drawer by drawer, and ends with the table and the unwritten", () => {
  const at = (id: string, place: string | null, sent = false) => ({ id, place, sent, copies: 1, ticks: [], part: part(id, 1, stock()) });
  const s = fetchStops([at("a", null), at("b", "z2"), at("c", "d2", true), at("d", "d2"), at("e", "d1"), at("f", "d2"), at("g", "deleted")], places);
  expect(s.map((x) => [x.kind, x.place?.id, x.zone?.id, x.lines.map((l) => l.id).join("")])).toEqual([
    ["place", "d1", "z1", "e"],
    ["place", "d2", "z1", "df"],
    ["place", "z2", "z2", "b"],
    ["table", undefined, undefined, "c"],
    ["none", undefined, undefined, "ag"],
  ]);
});

it("shows the drawer inside the picture's own edges", () => {
  const c = cropRound(places[2], places[0], 3);
  expect(c.x + c.w).toBeCloseTo(1);
  expect(c.x).toBeLessThan(0.85);
  expect((c.w * 1.6) / c.h).toBeCloseTo(3); // never stretched
  expect(c.y).toBeLessThan(0.45);
  expect(c.y + c.h).toBeGreaterThan(0.55);
  const wide = cropRound({ ...places[2], spotW: 1 }, places[0], 3);
  expect(wide).toMatchObject({ x: 0, w: 1 });
});
