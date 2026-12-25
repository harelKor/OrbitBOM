import { describe, expect, it } from "vitest";
import type { CardPart } from "@/components/bom/types";
import type { Batch } from "./fabModel";
import { allMade, buildWork, cantTake, nothingMade, onNow, planWork } from "./workModel";

const part = (id: string, more: Record<string, unknown> = {}, batch?: string) =>
  ({ id, classification: "inhouse", quantity: 2, designState: "Released", process1: "laser", doneProcess1: 0, addedProcesses: [], qaHeld: false, cotsQa: false, inRobot: 0, postDone: 0, material: "3mm 6061-T6", groups: batch ? [{ id: batch, name: batch, color: null }] : [], ...more }) as unknown as CardPart;
const batch = (id: string, more: Partial<Batch> = {}): Batch => ({ id, name: id, machine: "laser", madeBy: null, priority: "normal", gcode: null, createdAt: "2026-12-01T10:00:00Z", ...more });
const cnc = (more = {}) => ({ machine: "cnc", done: 0, qa: false, qaDone: false, ...more });
const on = { designState: "In Process 1" };
const keys = (l: { key: string }[]) => l.map((w) => w.key);

describe("Shop Fab's Work mode", () => {
  it("shows a member's own work, then their machines, then the others as counts", () => {
    const batches = [batch("mine", { madeBy: "Noa" }), batch("given", { madeBy: "Noa" }), batch("free"), batch("urgent", { priority: "critical" }), batch("busy", { madeBy: "Dan" }), batch("dans", { madeBy: "Dan" })];
    const parts = [
      part("a", on, "mine"), part("b", {}, "given"), part("c", {}, "free"), part("d", {}, "urgent"), part("e", on, "busy"), part("f", {}, "dans"),
      part("loose"), part("other", { process1: "lathe" }), part("new", { designState: "Not Started" }), part("bought", { classification: "cots" }), part("printed", { process1: "3d-bambu" }),
    ];
    const work = buildWork(batches, parts);
    const plan = planWork(work, { me: "Noa", machines: ["laser"] });
    expect(keys(plan.making)).toEqual(["mine"]);
    expect(keys(plan.forMe)).toEqual(["given"]);
    // Free work first (batches by priority, then loose parts), then what is someone else's.
    expect(plan.sections.map((s) => [s.machine, keys(s.work)])).toEqual([["laser", ["urgent", "free", "part:loose", "dans", "busy"]]]);
    expect(plan.others).toEqual([{ machine: "lathe", parts: 1 }]);
    expect(onNow(work)).toEqual(new Map([["laser", ["Noa", "Dan"]]]));
    // A machine picked takes the place of theirs, which joins the boxes.
    const picked = planWork(work, { me: "Noa", machines: ["laser"], picked: "lathe" });
    expect(picked.sections.map((s) => keys(s.work))).toEqual([["part:other"]]);
    expect(picked.others).toEqual([{ machine: "laser", parts: 5 }]);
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

  it("counts what is left of each part for All made", () => {
    const [w] = buildWork([batch("b")], [part("a", on, "b"), part("half", { designState: null, doneProcess1: 1 }, "b"), part("c", on, "b"), part("held", { doneProcess1: 2, designState: null, qaHeld: true }, "b")]);
    expect(allMade(w)).toEqual([
      { ids: ["a", "c"], changes: { add: { doneProcess1: 2 } } },
      { ids: ["half"], changes: { add: { doneProcess1: 1 } } },
    ]);
    expect(nothingMade(w)).toBe(false);
    expect(nothingMade(buildWork([batch("b")], [part("a", on, "b")])[0])).toBe(true);
  });

  it("asks for a material before a loose part can be taken", () => {
    expect(cantTake(buildWork([], [part("a", { material: null })])[0])).toBeTruthy();
    expect(cantTake(buildWork([], [part("a")])[0])).toBeNull();
  });
});
