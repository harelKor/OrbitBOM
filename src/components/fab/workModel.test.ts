import { describe, expect, it } from "vitest";
import type { CardPart } from "@/components/bom/types";
import { batchStage, joinStatus, type Batch } from "./fabModel";
import { computeStatus } from "@/lib/status";
import { planPartUpdate, type PartChanges } from "@/lib/parts/changes";
import type { BatchStockInfo } from "@/lib/fab/stockPlan";
import { TO_POST, TO_QA, allMade, alsoHere, buildWork, cantTake, doneSaves, finishedWork, machineCounts, materialCounts, mineByStock, nothingMade, ofMaterial, offcutAfter, oneMore, partsLeft, piecesMade, planWork, sentBackLine, undoQa } from "./workModel";

const part = (id: string, more: Record<string, unknown> = {}, batch?: string) =>
  ({ id, classification: "inhouse", quantity: 2, designState: "Released", process1: "laser", doneProcess1: 0, addedProcesses: [], qaHeld: false, cotsQa: false, inRobot: 0, postDone: 0, material: "3mm 6061-T6", groups: batch ? [{ id: batch, name: batch, color: null }] : [], ...more }) as unknown as CardPart;
const batch = (id: string, more: Partial<Batch> = {}): Batch => ({ id, name: id, machine: "laser", madeBy: null, priority: "normal", gcode: null, createdAt: "2026-12-01T10:00:00Z", ...more });
const cnc = (more = {}) => ({ machine: "cnc", done: 0, qa: false, qaDone: false, ...more });
const on = { designState: "In Process 1" };
const keys = (l: { key: string }[]) => l.map((w) => w.key);

describe("Shop Fab's Work mode", () => {
  it("shows a member's own work, then the machines picked", () => {
    const batches = [batch("mine", { madeBy: "Noa" }), batch("given", { madeBy: "Noa" }), batch("free"), batch("urgent", { priority: "critical" }), batch("busy", { madeBy: "Dan" }), batch("dans", { madeBy: "Dan" })];
    const parts = [
      part("a", on, "mine"), part("b", {}, "given"), part("c", {}, "free"), part("d", {}, "urgent"), part("e", on, "busy"), part("f", {}, "dans"),
      part("loose"), part("other", { process1: "lathe" }), part("new", { designState: "Not Started" }), part("bought", { classification: "cots" }), part("printed", { process1: "3d-bambu" }),
    ];
    const work = buildWork(batches, parts);
    const plan = planWork(work, { me: "Noa", shown: ["laser"] });
    expect(keys(plan.making)).toEqual(["mine"]);
    expect(keys(plan.forMe)).toEqual(["given"]);
    // Free work first (batches by priority, then loose parts), then what is someone else's.
    expect(plan.sections.map((s) => [s.machine, keys(s.work)])).toEqual([["laser", ["urgent", "free", "part:loose", "dans", "busy"]]]);
    // The boxes count everything still to make, theirs too.
    expect(machineCounts(work)).toEqual([{ machine: "laser", parts: 7 }, { machine: "lathe", parts: 1 }]);
    expect(planWork(work, { me: "Noa", shown: ["lathe"] }).sections.map((s) => keys(s.work))).toEqual([["part:other"]]);
  });

  // the toast after "I'm on it" (Harel, 2026-12-30).
  it("offers the free waiting parts of the same material at that machine", () => {
    const next = { doneProcess1: 2, designState: null, addedProcesses: [cnc()] };
    const work = buildWork(
      [batch("cut", { madeBy: "Noa" }), batch("free"), batch("mine", { madeBy: "Noa" })],
      [part("a"), part("b"), part("thick", { material: "6mm 6061-T6" }), part("lathe", { process1: "lathe" }), part("started", on), part("c", {}, "free"), part("m", on, "mine"), part("x", { process1: "cnc" }), part("y", next, "cut"), part("bare", { material: null })],
    );
    const of = (key: string) => alsoHere(work.find((w) => w.key === key)!, work).map((o) => [o.part.id, o.from]);
    expect(of("part:a")).toEqual([["b", null]]);
    // At their next machine, they come out of the batch they are still in.
    expect(of("part:x")).toEqual([["y", "cut"]]);
    // A batch is taken as it is; nothing goes with a part that has no material.
    expect(of("free")).toEqual([]);
    expect(of("part:bare")).toEqual([]);
  });

  it("finds a member's own batches of one material that are being made", () => {
    const work = buildWork(
      [batch("a", { madeBy: "Noa" }), batch("b", { madeBy: "Noa" }), batch("gcoded", { madeBy: "Noa", gcode: { id: "g", filename: "g.nc" } }), batch("given", { madeBy: "Noa" }), batch("dans", { madeBy: "Dan" })],
      [part("1", on, "a"), part("2", on, "b"), part("3", on, "gcoded"), part("4", {}, "given"), part("5", on, "dans")],
    );
    expect([...mineByStock(work, "Noa")].map(([k, l]) => [k, keys(l)])).toEqual([["laser\n3mm 6061-T6", ["a", "b"]]]);
  });

  it("counts the materials of what is shown, and shows one of them", () => {
    const six = { material: "6mm 6061-T6" };
    const work = buildWork(
      [batch("mine", { madeBy: "Noa" }), batch("free")],
      [part("a", on, "mine"), part("b", {}, "free"), part("c", {}, "free"), part("thick", six), part("none", { material: null }), part("shaft", { process1: "lathe", material: "Steel" })],
    );
    const plan = planWork(work, { me: "Noa", shown: ["laser"] });
    // The lathe isn't shown, so its steel isn't offered; the member's own work counts too.
    expect([...materialCounts(plan)].sort()).toEqual([["3mm 6061-T6", 3], ["6mm 6061-T6", 1], ["none", 1]]);
    expect(keys(ofMaterial(work, "6mm 6061-T6"))).toEqual(["part:thick"]);
    expect(keys(ofMaterial(work, "none"))).toEqual(["part:none"]);
    expect(ofMaterial(work, null)).toBe(work);
  });

  it("keeps the material picked while its last cards can still be undone", () => {
    const work = buildWork([], [part("a", { designState: "Ready for QA" })], new Map([["a", "laser"]]));
    const plan = planWork(work, { me: "Noa", shown: ["laser"] });
    expect(work.map((w) => w.state)).toEqual(["sent"]);
    expect([...materialCounts(plan)]).toEqual([]);
    expect([...materialCounts(plan, "3mm 6061-T6")]).toEqual([["3mm 6061-T6", 0]]);
  });

  it("puts a batch's parts at their next machine on one card there, for anyone to take", () => {
    const next = { doneProcess1: 2, designState: null, addedProcesses: [cnc()] };
    const work = buildWork([batch("cut", { madeBy: "Noa", priority: "high" })], [part("a", next, "cut"), part("b", next, "cut"), part("c", on, "cut")]);
    expect(work.map((w) => [w.machine, w.parts.length, w.state, w.owner, w.from?.id ?? null])).toEqual([["laser", 1, "making", "Noa", null], ["cnc", 2, "waiting", null, "cut"]]);
    // Waiting for CAD's QA before that machine: nobody's work yet.
    expect(buildWork([batch("cut")], [part("a", { doneProcess1: 2, designState: null, addedProcesses: [cnc({ qa: true })] }, "cut")])).toEqual([]);
  });

  it("follows a batch from waiting to post processing", () => {
    const state = (...parts: CardPart[]) => buildWork([batch("b", { madeBy: "Noa" })], parts)[0]?.state;
    expect(state(part("a", { designState: "Gcoded" }, "b"))).toBe("waiting");
    expect(state(part("a", on, "b"), part("b", {}, "b"))).toBe("making");
    expect(state(part("a", { doneProcess1: 2, designState: null, qaHeld: true }, "b"))).toBe("made");
    expect(state(part("a", { designState: "Post Processing" }, "b"))).toBe("post");
    expect(state(part("a", { designState: "Ready for QA" }, "b"))).toBeUndefined();
    // QA sent one back: it waits for someone again.
    expect(state(part("a", { designState: "Reproduction" }, "b"), part("b", { designState: "In Stock" }, "b"))).toBe("waiting");
  });

  it("keeps what was just moved to QA in its place, then lists it as finished", () => {
    const qa = part("a", { designState: "Ready for QA" }, "b");
    const b = batch("b", { madeBy: "Noa" });
    const sent = buildWork([b], [qa], new Map([["a", "laser"]]));
    expect(sent.map((w) => [w.state, w.parts.length])).toEqual([["sent", 1]]);
    expect(keys(planWork(sent, { me: "Noa", shown: ["laser"] }).making)).toEqual(["b"]);
    expect(machineCounts(sent)).toEqual([]);
    expect(finishedWork([b], [qa], sent, "Noa")).toEqual([]);
    // The next visit.
    const later = buildWork([b], [qa]);
    expect(keys(finishedWork([b], [qa], later, "Noa"))).toEqual(["b"]);
    expect(finishedWork([b], [qa], later, "Dan")).toEqual([]);
    // One of two moved: the card goes on with the other.
    expect(buildWork([b], [qa, part("c", on, "b")], new Map([["a", "laser"]])).map((w) => [w.state, w.parts.map((p) => p.id)])).toEqual([["making", ["c"]]]);
  });

  it("keeps what was just moved to Post Processing in its place too", () => {
    const post = part("a", { designState: "Post Processing" }, "b");
    const work = buildWork([batch("b", { madeBy: "Noa" })], [post], new Map([["a", "laser"]]));
    expect(work.map((w) => w.state)).toEqual(["sent"]);
    expect(keys(planWork(work, { me: "Noa", shown: ["laser"] }).making)).toEqual(["b"]);
    // Its status changed back: it's being made again.
    expect(buildWork([batch("b", { madeBy: "Noa" })], [part("a", on, "b")], new Map([["a", "laser"]]))[0].state).toBe("making");
  });

  it("puts a part moved to QA or Post Processing back where it was", () => {
    const go = (p: CardPart, c: PartChanges) => ({ ...p, ...planPartUpdate(p, c, "ui").set }) as CardPart;
    const cases: [CardPart, PartChanges][] = [
      [part("held", { doneProcess1: 2, designState: null, qaHeld: true }), { qaHeld: false }],
      [part("half", { doneProcess1: 1, designState: null }), { status: "Ready for QA" }],
      [part("held2", { doneProcess1: 2, designState: null, qaHeld: true, addedProcesses: [cnc({ qa: true })] }), { qaHeld: false }],
      [part("post", { designState: "Post Processing", postDone: 1 }), { status: "Ready for QA", add: { postDone: 1 } }],
      [part("on", on), { status: "Ready for QA" }],
      [part("held3", { doneProcess1: 2, designState: null, qaHeld: true }), { status: "Post Processing", atProcess: true }],
      [part("on2", on), { status: "Post Processing", atProcess: true }],
      [part("half2", { doneProcess1: 1, designState: null }), { status: "Post Processing", atProcess: true }],
      [part("released"), { status: "Ready for QA" }],
      [part("second", { doneProcess1: 2, designState: null, addedProcesses: [cnc({ done: 1 })] }), { status: "Ready for QA" }],
      // A remake with its good pieces counted, waiting or sent out.
      [part("remake", { quantity: 4, doneProcess1: 3, designState: "Reproduction" }), { status: "Ready for QA" }],
      [part("remake2", { quantity: 4, doneProcess1: 3, designState: "Released" }), { status: "Post Processing", atProcess: true }],
    ];
    for (const [before, change] of cases) {
      const moved = go(before, change);
      expect([before.id, computeStatus(moved)]).toEqual([before.id, change.status ?? "Ready for QA"]);
      const back = go(moved, undoQa(before));
      expect([before.id, computeStatus(back), back.doneProcess1, back.postDone, back.addedProcesses.map((p) => p.done)]).toEqual([before.id, computeStatus(before), before.doneProcess1, before.postDone, before.addedProcesses.map((p) => p.done)]);
    }
  });

  it("gives a part joining a batch only a status of being made", () => {
    expect(joinStatus([part("a")])).toBe("Released");
    expect(joinStatus([part("a", on), part("b", { designState: "In Stock" })])).toBe("In Process 1");
    expect(joinStatus([part("a", { doneProcess1: 2, designState: null, addedProcesses: [cnc()] })])).toBe("Released");
    for (const designState of ["Ready for QA", "Post Processing", "Gcoded", "Reproduction", "Secondary Production", "In Stock"]) expect([designState, joinStatus([part("a", { designState })])]).toEqual([designState, null]);
    expect(batchStage([])).toBe("inProcess");
  });

  it("counts what is left of each part for All made", () => {
    const [w] = buildWork([batch("b")], [part("a", on, "b"), part("half", { designState: null, doneProcess1: 1 }, "b"), part("c", on, "b"), part("held", { doneProcess1: 2, designState: null, qaHeld: true }, "b")]);
    expect(allMade(w)).toEqual([
      { ids: ["a", "c"], changes: { add: { doneProcess1: 2 } } },
      { ids: ["half"], changes: { add: { doneProcess1: 1 } } },
    ]);
    expect(nothingMade(w)).toBe(false);
    expect(nothingMade(buildWork([batch("b")], [part("a", on, "b")])[0])).toBe(true);
  });

  it("orders loose parts by what QA sent back, what assembly waits for, then their sheet", () => {
    const parts = [part("thick", { material: "6mm 6061-T6" }), part("thin2"), part("waited", { material: "6mm 6061-T6" }), part("again", { material: "9mm 6061-T6", designState: "Reproduction" }), part("thin1")];
    const work = buildWork([], parts, new Map(), { waited: { steps: 1, lastFor: 1, first: 0 } });
    expect(keys(planWork(work, { me: "Noa", shown: ["laser"] }).sections[0].work)).toEqual(["part:again", "part:waited", "part:thin1", "part:thin2", "part:thick"]);
  });

  it("counts parts in a section's number and pieces on the card being made", () => {
    const [w] = buildWork([batch("b")], [part("a", { designState: null, doneProcess1: 1 }, "b"), part("b", on, "b"), part("gone", { designState: "Ready for QA" }, "b")]);
    expect(partsLeft([w])).toBe(2);
    expect(piecesMade(w)).toEqual({ made: 3, of: 6 });
    const sent = buildWork([batch("s")], [part("q", { designState: "Ready for QA" }, "s")], new Map([["q", "laser"]]));
    expect(partsLeft(sent)).toBe(0);
  });

  it("says which part QA sent back and why", () => {
    const fail = { at: "", by: null, note: null, failed: [{ text: "Holes fit" }], pieces: null };
    const named = (id: string, more = {}) => part(id, { displayName: id, onshapeName: id, ...more });
    expect(sentBackLine([named("a")])).toBeNull();
    expect(sentBackLine([named("a"), named("b", { designState: "Reproduction", qaFail: { ...fail, note: "Bent\nat the corner" } })])).toBe("b: Bent");
    expect(sentBackLine([named("b", { ...on, qaFail: fail })])).toBe("b: Holes fit");
    // From the status menu there's only the note, which may go on after it.
    expect(sentBackLine([named("b", { designState: "Reproduction", note: "Old\n\nReproduction: too small\n\nCall Dan" }), named("c", { designState: "Secondary Production" })])).toBe("b +1: too small");
    expect(sentBackLine([named("c", { designState: "Secondary Production", note: "Call Dan" })])).toBe("c");
  });

  it("asks for a material before a loose part can be taken", () => {
    expect(cantTake(buildWork([], [part("a", { material: null })])[0])).toBeTruthy();
    expect(cantTake(buildWork([], [part("a")])[0])).toBeNull();
  });

  // "+1 made" (Harel, 2026-12-30): the card's own "+", only on a part made on its own.
  it("counts one more of a part made on its own, never on a batch of several", () => {
    const [loose] = buildWork([], [part("a", on)]);
    expect(oneMore(loose)).toEqual({ part: loose.parts[0], changes: { add: { doneProcess1: 1 } } });
    const [two] = buildWork([batch("b")], [part("a", on, "b"), part("c", on, "b")]);
    expect(oneMore(two)).toBeNull();
    // A part taken on its own is a batch of one.
    const [own] = buildWork([batch("b")], [part("a", on, "b")]);
    expect(oneMore(own)?.part.id).toBe("a");
    // The other part is made and held for QA: still a batch (Harel, 2027-01-02).
    const [last] = buildWork([batch("b")], [part("a", { doneProcess1: 1, designState: null }, "b"), part("held", { doneProcess1: 2, designState: null, qaHeld: true }, "b")]);
    expect(oneMore(last)).toBeNull();
  });

  // The Done window (Harel, 2026-12-30): one window in place of Move to QA?, the QA drawer and the offcut.
  it("saves where each made part goes, put in its place there with the same save", () => {
    const parts = [part("a"), part("b"), part("c"), part("d")];
    const where = { a: "qa", b: "qa", c: "pp", d: "skip" } as const;
    expect(doneSaves(parts, (p) => where[p.id as keyof typeof where], { qa: true, pp: true })).toEqual([
      { ids: ["a", "b"], changes: { ...TO_QA, keptIn: "qa" } },
      { ids: ["c"], changes: { ...TO_POST, keptIn: "pp" } },
    ]);
    // "Not in the drawer yet": the parts move, To organise still lists them.
    expect(doneSaves(parts, () => "qa", { qa: false, pp: true })).toEqual([{ ids: ["a", "b", "c", "d"], changes: TO_QA }]);
  });

  it("knows when a count finishes the batch's sheet, shared sheets too", () => {
    const line = (sheet: string, shared = false) => ({ id: `l-${sheet}`, sheet, answer: "taken" as const, open: true, shared, plate: true, taken: [], kept: [], by: null, at: "2026-12-01T10:00:00Z", cutFor: null });
    const stock = (sheet: string, shared = false): BatchStockInfo => ({ itemId: "i", lines: [line(sheet, shared)], undone: false, stamp: "s" });
    const made = [part("a", { doneProcess1: 2, designState: null, qaHeld: true }, "b")];
    const cutting = [part("a", { doneProcess1: 1, designState: null }, "b")];
    const alone = [{ id: "b", machine: "laser", stock: stock("s1"), cut: "cutting" as const, parts: [] }];
    expect(offcutAfter("b", alone, made)).toBe(true);
    expect(offcutAfter("b", alone, cutting)).toBe(false);
    // Another batch on the same sheet is still being cut: its last count asks.
    const shared = [...alone, { id: "o", machine: "laser", stock: stock("s1", true), cut: "cutting" as const, parts: [] }];
    expect(offcutAfter("b", shared, made)).toBe(false);
    // No sheet taken (a print pack, a factory pack): nothing to ask.
    expect(offcutAfter("b", [{ id: "b", machine: "laser", stock: null, cut: "cutting", parts: [] }], made)).toBe(false);
  });
});
