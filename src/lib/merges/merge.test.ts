import { expect, it } from "vitest";
import { fanOutChanges, fanOutEdit, mergedRow } from "./merge";
import { resolveCounterAdds } from "@/lib/parts/changes";
import { computeStatus } from "@/lib/status";

it("fans counters out by quantity and keeps the name on the merge", () => {
  const members = [
    { id: "a", quantity: 4 },
    { id: "b", quantity: 2 },
    { id: "c", quantity: 3 },
  ];
  expect(fanOutChanges(members, { doneProcess1: 7, note: "deburr" })).toEqual({
    perMember: [
      { id: "a", changes: { doneProcess1: 4, note: "deburr" } },
      { id: "b", changes: { doneProcess1: 2, note: "deburr" } },
      { id: "c", changes: { doneProcess1: 1, note: "deburr" } },
    ],
  });
  expect(fanOutChanges(members, { displayName: "Spacers" })).toEqual({ rename: "Spacers", perMember: [] });
  expect(fanOutChanges(members, { doneProcess1: 12 }).perMember.map((p) => p.changes.doneProcess1)).toEqual([4, 2, 6]);
});

it("builds the merged row", () => {
  const base = { partNumber: "P1", displayName: null, addedProcesses: [] };
  const row = mergedRow({ id: "m1", name: "Spacers" }, [
    { ...base, id: "a", quantity: 4, doneProcess1: 4 },
    { ...base, id: "b", quantity: 2, doneProcess1: 1 },
  ] as never[]);
  expect(row).toMatchObject({ id: "merge:m1", displayName: "Spacers", quantity: 6, doneProcess1: 5, memberIds: ["a", "b"] });
});

it("is finished only when every member is, against what they were released at", () => {
  const base = { partNumber: "P1", displayName: null, classification: "inhouse", process1: "cnc", stockCount: 0, addedProcesses: [], qaHeld: false, cotsQa: false, designState: null, inRobot: null };
  const m = (id: string, quantity: number, released: number, doneProcess1: number, more = {}) => ({ ...base, id, quantity, doneProcess1, releasedSnapshot: { quantity: released }, ...more });
  const merged = (...members: object[]) => mergedRow({ id: "m1", name: "Spacers" }, members as never[]);
  const status = (...members: object[]) => computeStatus(merged(...members));
  expect(status(m("a", 4, 4, 4), m("b", 2, 2, 0))).toBe("In Process 1");
  expect(status(m("a", 4, 4, 4), m("b", 2, 2, 2))).toBe("Ready for QA");
  // CAD's quantity moved after the release: still the released ones.
  expect(status(m("a", 6, 4, 4), m("b", 2, 2, 2))).toBe("Ready for QA");
  expect(status(m("a", 4, 4, 0, { designState: "Ready for QA" }), m("b", 2, 2, 0, { designState: "Released" }))).toBe("Released");
  expect(status(m("a", 4, 4, 0, { designState: "In Stock" }), m("b", 2, 2, 0, { designState: "Ready for QA" }))).toBe("Ready for QA");
  const members = [m("a", 6, 4, 4), m("b", 2, 2, 0)] as never[];
  expect(fanOutChanges(members, resolveCounterAdds(mergedRow({ id: "m1", name: "S" }, members), { add: { doneProcess1: 1 } })).perMember.map((p) => p.changes.doneProcess1)).toEqual([4, 1]);
});

it("counts one piece on a merged row's added process once (BOM-5)", () => {
  const cnc = (done: number) => [{ machine: "cnc", done, qa: false, qaDone: false }];
  const members = [
    { partNumber: "P1", displayName: null, id: "a", quantity: 2, doneProcess1: 2, stockCount: 0, addedProcesses: cnc(1) },
    { partNumber: "P1", displayName: null, id: "b", quantity: 2, doneProcess1: 2, stockCount: 0, addedProcesses: cnc(0) },
    { partNumber: "P1", displayName: null, id: "c", quantity: 2, doneProcess1: 2, stockCount: 0, addedProcesses: cnc(0) },
  ] as never[];
  const row = mergedRow({ id: "m1", name: "Spacers" }, members);
  const resolved = resolveCounterAdds(row, { addAt: { process: 2, delta: 1 } });
  expect(resolved).toEqual({ addedDone: [2] });
  expect(fanOutChanges(members, resolved).perMember.map((p) => p.changes.addedDone)).toEqual([[2], [0], [0]]);
});

it("an edit goes to the parts it is about, and keeps what the shop counted on them", () => {
  const base = { partNumber: "P1", displayName: null, classification: "inhouse", process1: "laser", stockCount: 0, qaHeld: false, cotsQa: false, inRobot: 0, addedProcesses: [] };
  const m = (id: string, quantity: number, doneProcess1: number, more = {}) => ({ ...base, id, quantity, doneProcess1, designState: null, ...more });
  const cnc = (done: number) => ({ addedProcesses: [{ machine: "cnc", done, qa: false, qaDone: false }] });
  const edit = (members: object[], changes: Parameters<typeof fanOutEdit>[2]) => fanOutEdit({ id: "m1", name: "Spacers" }, members as never[], changes);
  // Three of B are made, A is untouched: one more is A's, and B keeps its three.
  const two = [m("a", 4, 0), m("b", 4, 3)];
  expect(edit(two, { add: { doneProcess1: 1 } }).perMember).toEqual([{ id: "a", changes: { add: { doneProcess1: 1 } } }]);
  expect(edit(two, { add: { doneProcess1: 5 } }).perMember.map((p) => p.changes.add)).toEqual([{ doneProcess1: 4 }, { doneProcess1: 1 }]);
  expect(edit(two, { add: { doneProcess1: -1 } }).perMember).toEqual([{ id: "b", changes: { add: { doneProcess1: -1 } } }]);
  expect(edit([m("a", 2, 2, cnc(0)), m("b", 2, 2, cnc(1))], { addAt: { process: 2, delta: 3 } }).perMember.map((p) => p.changes.addAt)).toEqual([{ process: 2, delta: 2 }, { process: 2, delta: 1 }]);
  // A status is for the ones behind: a finished one isn't sent back with them.
  const mixed = [m("done", 4, 0, { designState: "In Stock" }), m("qa", 2, 2), m("new", 2, 0, { designState: "Released" })];
  const ids = (status: string) => edit(mixed, { status }).perMember.map((p) => p.id);
  expect(ids("In Process 1")).toEqual(["new"]);
  expect(ids("Ready for QA")).toEqual(["new"]);
  expect(ids("In Stock")).toEqual(["qa", "new"]);
  expect(edit([mixed[0]], { status: "Released" }).perMember.map((p) => p.id)).toEqual(["done"]);
  // Anything else is every part's.
  expect(edit(mixed, { note: "deburr" }).perMember.map((p) => p.id)).toEqual(["done", "qa", "new"]);
  expect(edit(mixed, { displayName: "Long" })).toEqual({ rename: "Long", perMember: [] });
});
