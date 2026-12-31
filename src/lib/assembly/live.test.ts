import { describe, expect, it } from "vitest";
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import { mergeLive, sameSteps, withInRobot, withLive } from "./live";
import type { PartStock } from "./stock";

const stock = (o: Partial<PartStock> = {}): PartStock => ({ have: 4, inRobot: 0, inStock: true, made: 0, status: "In Stock", where: { kind: "shelf" }, due: null, item: null, place: null, sent: false, ...o });
const step = (id: string, o: Partial<AssemblyStep> = {}): AssemblyStep => ({
  id,
  systemId: "s1",
  subCode: null,
  position: 0,
  kind: "step",
  subRef: null,
  systemRef: null,
  title: id,
  body: "",
  critical: false,
  partKeys: [],
  stepRefs: [],
  camera: null,
  imageKey: null,
  imageUrl: null,
  tick: null,
  updatedAt: "2027-01-10T10:00:00.000Z",
  ...o,
});
const part = (id: string, o: Partial<AssemblyPart> = {}): AssemblyPart => ({ key: id, id, systemId: "s1", name: id, number: null, qty: 4, sub: null, cots: true, thumbUrl: null, stock: stock(), ...o });
const page = (): AssemblyData => ({ systems: [{ id: "s1", name: "300 Intake" }], parts: [part("p1"), part("p2", { stock: stock({ inRobot: 2 }) })], subs: [], steps: [step("a"), step("b", { tick: { by: "Dana", at: "2027-01-11T10:00:00.000Z" } })] });
const anna = { id: "m1", by: "Anna", since: "2027-01-12T09:00:00.000Z" };

describe("a tick's rows put into the page", () => {
  it("ticks a step, counts its parts in, and leaves the rest as they were", () => {
    const before = page();
    const after = withLive(before, { ticks: { a: { by: "Anna Levi", at: "2027-01-12T10:00:00.000Z" } }, inRobot: { p1: 4 } });
    expect(after.steps[0].tick).toEqual({ by: "Anna Levi", at: "2027-01-12T10:00:00.000Z" });
    expect(after.steps[1]).toBe(before.steps[1]);
    expect(after.parts[0].stock).toMatchObject({ inRobot: 4, have: 4 });
    expect(after.parts[1]).toBe(before.parts[1]);
  });
  it("is the same page when nothing moved", () => {
    const before = page();
    expect(withLive(before, { ticks: { b: { by: "Dana", at: "2027-01-11T10:00:00.000Z" } }, inRobot: { p2: 2 } })).toBe(before);
    expect(withLive(before, {})).toBe(before);
  });
  it("takes who is on what as a whole: a step not in it has nobody", () => {
    const before = { ...page(), steps: [step("a", { working: anna }), step("b")] };
    const moved = withLive(before, { working: { b: anna } });
    expect(moved.steps[0].working).toBeUndefined();
    expect("working" in moved.steps[0]).toBe(false);
    expect(moved.steps[1].working).toEqual(anna);
    expect(withLive(before, { working: { a: { ...anna } } })).toBe(before);
  });
  it("with every part's count, a part left out has none in the robot", () => {
    const after = withLive(page(), { inRobot: {}, allParts: true });
    expect(after.parts[1].stock?.inRobot).toBe(0);
  });
});

describe("a part's count moved", () => {
  it("never past what the BOM asks for", () => {
    expect(withInRobot(stock(), 9, 4)).toMatchObject({ inRobot: 4, have: 4 });
  });
  it("copies taken out of the robot are still here", () => {
    expect(withInRobot(stock({ have: 4, inRobot: 4 }), 1, 4)).toMatchObject({ inRobot: 1, have: 4 });
  });
  it("a part whose only copies here were the robot's has fewer here", () => {
    expect(withInRobot(stock({ have: 3, inRobot: 3, inStock: false }), 1, 4)).toMatchObject({ inRobot: 1, have: 1 });
    expect(withInRobot(stock({ have: 3, inRobot: 1, inStock: false }), 0, 4)).toMatchObject({ inRobot: 0, have: 3 });
  });
});

it("a newer answer wins over an older one", () => {
  const a = { ticks: { a: null }, working: { a: anna }, inRobot: { p1: 1, p2: 2 } };
  const b = { ticks: { b: null }, inRobot: { p1: 3 } };
  expect(mergeLive(a, b)).toEqual({ ticks: { a: null, b: null }, working: { a: anna }, inRobot: { p1: 3, p2: 2 }, allParts: false });
  expect(mergeLive(a, { working: {}, inRobot: { p2: 1 }, allParts: true })).toMatchObject({ working: {}, inRobot: { p2: 1 }, allParts: true });
  expect(mergeLive({ inRobot: { p2: 1 }, allParts: true }, { inRobot: { p1: 2 } })).toMatchObject({ inRobot: { p1: 2, p2: 1 }, allParts: true });
});

it("the server's ticks go in only while its steps are the page's", () => {
  const data = { ...page(), steps: [...page().steps, step("d", { draft: true })] };
  const rows = data.steps.filter((s) => !s.draft).map((s) => ({ id: s.id, updatedAt: s.updatedAt! }));
  expect(sameSteps(data, rows)).toBe(true); // a draft only CAD's page holds doesn't count
  expect(sameSteps(data, [...rows, { id: "c", updatedAt: "2027-01-12T10:00:00.000Z" }])).toBe(false); // a step added
  expect(sameSteps(data, rows.slice(1))).toBe(false); // one deleted
  expect(sameSteps(data, [{ ...rows[0], updatedAt: "2027-01-12T11:00:00.000Z" }, rows[1]])).toBe(false); // one edited
});
