import { describe, expect, it } from "vitest";
import { isCounterOnly, planPartUpdate, type PartRow } from "./changes";
import { partChangesSchema } from "./changesSchema";
import { computeStatus, partStatusLabel } from "@/lib/status";

const part: PartRow = {
  displayName: null,
  partNumber: null,
  classification: "inhouse",
  description: null,
  material: "3mm 6061-T6",
  quantity: 2,
  process1: "cnc",
  addedProcesses: [] as { machine: string; done: number; qa: boolean; qaDone?: boolean }[],
  designState: "Gcoded",
  doneProcess1: 0,
  qaHeld: false,
  cotsQa: false,
  priority: "normal",
  deadline: null,
  designerName: null,
  fabricators: {},
  note: null,
  estMinutes: null,
  actualMinutes: null,
  drawingUrl: null,
  inventoryItemId: null,
  cotsLinks: [],
  unitPrice: null,
  cotsCategory: null,
  stockCount: 0,
  postDone: 0,
  cotsSentBack: null,
  cotsDeliveryDate: null,
  orderName: null,
  orderMerge: null,
  orderQty: null,
  assemblySentAt: null,
  inRobot: 0,
  spareQty: 0,
  overriddenFields: [],
};

describe("planPartUpdate", () => {
  it("skips unchanged fields", () => {
    expect(planPartUpdate(part, { material: "3mm 6061-T6", priority: "normal" }, "ui")).toEqual({
      set: {},
      history: [],
    });
  });

  it("marks Onshape fields as overridden when edited in the app", () => {
    const plan = planPartUpdate(part, { material: "2mm 6061-T6", note: "deburr" }, "ui");
    expect(plan.set).toEqual({
      material: "2mm 6061-T6",
      note: "deburr",
      overriddenFields: ["material"],
    });
    expect(plan.history).toEqual([
      { field: "material", oldValue: "3mm 6061-T6", newValue: "2mm 6061-T6" },
      { field: "note", oldValue: null, newValue: "deburr" },
      // Recorded too, so undoing the edit gives the field back to Onshape's sync.
      { field: "overriddenFields", oldValue: [], newValue: ["material"] },
    ]);
  });

  it("joins the reason a part is sent back to its note, and drops the photo with the note", () => {
    const photo = "notes/photos/00000000-0000-4000-8000-000000000000.jpg";
    const sent = planPartUpdate({ ...part, note: "Deburr" }, { status: "Secondary Production", reason: "bore too small", notePhoto: photo }, "ui").set;
    expect(sent).toMatchObject({ designState: "Secondary Production", note: "Deburr\n\nSecondary Production: bore too small", notePhoto: photo });
    expect("reason" in sent).toBe(false);
    expect(planPartUpdate({ ...part, note: "x", notePhoto: photo }, { note: null }, "ui").set).toEqual({ note: null, notePhoto: null });
    expect(partChangesSchema.safeParse({ notePhoto: "parts/other.jpg" }).success).toBe(false);
  });

  it("doesn't mark overrides for sync writes", () => {
    expect(planPartUpdate(part, { material: "2mm 6061-T6" }, "sync").set).toEqual({
      material: "2mm 6061-T6",
    });
  });

  it("keeps the post-processed count only through Post Processing and the done statuses", () => {
    const counted = { ...part, postDone: 2 };
    expect(planPartUpdate(counted, { status: "Ready for QA" }, "ui").set.postDone).toBeUndefined();
    expect(planPartUpdate(counted, { status: "Post Processing" }, "ui").set.postDone).toBeUndefined();
    expect(planPartUpdate(counted, { status: "Released" }, "ui").set.postDone).toBe(0);
    expect(planPartUpdate(counted, { status: "Ready for QA", postDone: 3 }, "ui").set.postDone).toBe(3);
  });

  it("resets counters when a status is chosen", () => {
    const plan = planPartUpdate({ ...part, doneProcess1: 1, designState: null }, { status: "In Stock" }, "ui");
    expect(plan.set).toEqual({ designState: "In Stock", doneProcess1: 0 });
  });

  it("clears the stored status when a counter moves", () => {
    expect(planPartUpdate(part, { doneProcess1: 1 }, "ui").set).toEqual({
      doneProcess1: 1,
      designState: null,
    });
  });

  it("makes a COTS part In-house when it gets a machine", () => {
    const cots = { ...part, classification: "cots" as const };
    expect(planPartUpdate(cots, { process1: "cnc" }, "ui").set.classification).toBe("inhouse");
    expect(planPartUpdate(cots, { process1: null }, "ui").set.classification).toBeUndefined();
    expect(planPartUpdate(cots, { process1: "cnc" }, "sync").set.classification).toBeUndefined();
  });

  it("merges fabricators by slot", () => {
    const plan = planPartUpdate({ ...part, fabricators: { process1: "Noa" } }, { fabricators: { process2: "Ido" } }, "ui");
    expect(plan.set.fabricators).toEqual({ process1: "Noa", process2: "Ido" });
  });
});

describe("counter steps", () => {
  it("counts from the saved part, not the page's copy", () => {
    // Two phones both saw 0 made and pressed +: each step lands on what is saved by then.
    const first = planPartUpdate(part, { add: { doneProcess1: 1 } }, "ui");
    expect(first.set).toMatchObject({ doneProcess1: 1, designState: null });
    const second = planPartUpdate({ ...part, ...first.set }, { add: { doneProcess1: 1 } }, "ui");
    expect(second.set).toEqual({ doneProcess1: 2 });
  });

  it("stays between 0 and the quantity", () => {
    expect(planPartUpdate({ ...part, designState: null, doneProcess1: 2 }, { add: { doneProcess1: 1 } }, "ui").history).toEqual([]);
    expect(planPartUpdate(part, { add: { postDone: -1 } }, "ui").history).toEqual([]);
    expect(planPartUpdate({ ...part, postDone: 1 }, { add: { postDone: 1 } }, "ui").set).toEqual({ postDone: 2 });
  });
});

describe("partChangesSchema", () => {
  it("rejects unknown machines and statuses", () => {
    expect(partChangesSchema.safeParse({ process1: "plasma" }).success).toBe(false);
    expect(partChangesSchema.safeParse({ status: "Done" }).success).toBe(false);
  });

  it("turns empty text into null", () => {
    expect(partChangesSchema.parse({ note: "  " })).toEqual({ note: null });
  });
});

describe("added processes (Harel, 2026-11-20)", () => {
  const bend = { machine: "bending", done: 0, qa: true, qaDone: false };
  const two: PartRow = { ...part, designState: null, addedProcesses: [bend] };
  it("counts at an added process from the saved count", () => {
    const approved = { ...bend, qaDone: true };
    const plan = planPartUpdate({ ...two, doneProcess1: 2, addedProcesses: [approved] }, { addAt: { process: 2, delta: 1 } }, "ui");
    expect(plan.set.addedProcesses).toEqual([{ ...approved, done: 1 }]);
  });
  // Audit 2026-11-25, BOM-1: a "+" at a process waiting for QA would have skipped the QA.
  it("counts nothing at a process still waiting for QA", () => {
    const waiting = { ...two, doneProcess1: 2 };
    expect(planPartUpdate(waiting, { addAt: { process: 2, delta: 1 } }, "ui").set.addedProcesses).toBeUndefined();
    expect(planPartUpdate({ ...waiting, qaHeld: true }, { addedDone: [1] }, "ui").set.addedProcesses).toBeUndefined();
    // Taking back the process before still works.
    expect(planPartUpdate(waiting, { add: { doneProcess1: -1 } }, "ui").set.doneProcess1).toBe(1);
  });
  // Audit 2026-11-25, FAB-1/FAB-2: To Fab's Released / In Process 1 land on the part's own process.
  it("takes a To Fab status at the process the part is at", () => {
    const laserCnc: PartRow = { ...part, process1: "laser", designState: null, doneProcess1: 2, addedProcesses: [{ machine: "cnc", done: 1, qa: true, qaDone: true }] };
    const released = planPartUpdate(laserCnc, { status: "Released", atProcess: true }, "ui").set;
    // Both machines' counts and the QA stay as they are (not in the change; Harel, 2026-12-25).
    expect(released).toEqual({ designState: "Released" });
    expect(partStatusLabel({ ...laserCnc, ...released })).toBe("Released P2");
    expect(planPartUpdate(laserCnc, { status: "In Process 1", atProcess: true }, "ui").set).toEqual({});
    // Waiting for QA before CNC: still at the laser, and the QA isn't approved by a drag.
    const atQa: PartRow = { ...laserCnc, addedProcesses: [{ machine: "cnc", done: 0, qa: true, qaDone: false }] };
    expect(planPartUpdate(atQa, { status: "Released", atProcess: true }, "ui").set).toMatchObject({ designState: "Released", doneProcess1: 0 });
    // A half-made part keeps its count; a finished one starts over.
    expect(planPartUpdate({ ...part, designState: null, doneProcess1: 1 }, { status: "Released", atProcess: true }, "ui").set).toEqual({ designState: "Released" });
    expect(planPartUpdate({ ...part, addedProcesses: [], designState: null, doneProcess1: 2 }, { status: "Released", atProcess: true }, "ui").set).toMatchObject({ designState: "Released", doneProcess1: 0 });
    // Picked in the BOM, it stays at CNC too and keeps the laser's count (Harel, 2026-11-26).
    const picked = planPartUpdate(laserCnc, { status: "Released" }, "ui").set;
    expect(picked.designState).toBe("Released");
    expect(picked.doneProcess1).toBeUndefined();
  });
  // Audit 2026-11-25, BOM-4.
  it("Release's bar releases only parts not released yet", () => {
    expect(planPartUpdate({ ...part, designState: "Not Started" }, { status: "Released", ifUnreleased: true }, "ui").set.designState).toBe("Released");
    expect(planPartUpdate({ ...part, designState: null, doneProcess1: 1 }, { status: "Released", ifUnreleased: true }, "ui").set).toEqual({});
    expect(planPartUpdate({ ...part, designState: "In Stock" }, { status: "Released", ifUnreleased: true }, "ui").set).toEqual({});
  });
  it("approves a mid-way QA into the next process", () => {
    const plan = planPartUpdate({ ...two, doneProcess1: 2 }, { qa: "approve" }, "ui");
    expect(plan.set.addedProcesses).toEqual([{ ...bend, qaDone: true }]);
    const back = planPartUpdate({ ...two, doneProcess1: 2, addedProcesses: [{ ...bend, qaDone: true }] }, { qa: "reopen" }, "ui");
    expect(back.set.addedProcesses).toEqual([bend]);
  });
  it("keeps the later processes' counts when one is taken out (BOM-6)", () => {
    const cnc = { machine: "cnc", done: 2, qa: true, qaDone: true };
    const saved = { ...two, doneProcess1: 2, addedProcesses: [cnc, { ...bend, done: 1 }] };
    // CNC removed: Bending keeps its 1 (by position it was matched with CNC and lost it).
    const removed = planPartUpdate(saved, { addedProcesses: [{ machine: "bending", qa: true, from: 1 }] }, "ui");
    expect(removed.set.addedProcesses).toEqual([{ ...bend, done: 1 }]);
    // Two CNC steps, the first taken out: the second keeps its own count and QA, not the first's.
    const twice = { ...saved, addedProcesses: [cnc, { ...cnc, done: 0, qaDone: false }] };
    const second = planPartUpdate(twice, { addedProcesses: [{ machine: "cnc", qa: true, from: 1 }] }, "ui");
    expect(second.set.addedProcesses).toEqual([{ ...cnc, done: 0, qaDone: false }]);
    expect(partChangesSchema.parse({ addedProcesses: [{ machine: "cnc", qa: false, from: 1 }] })).toEqual({ addedProcesses: [{ machine: "cnc", qa: false, from: 1 }] });
  });
  it("reopening a final QA lands on the final Ready for QA, every process still made", () => {
    const laserCnc = (qa: boolean): PartRow => ({ ...part, process1: "laser", quantity: 10, designState: null, doneProcess1: 10, addedProcesses: [{ machine: "cnc", done: 10, qa, qaDone: qa }] });
    for (const qa of [false, true]) {
      const before = laserCnc(qa);
      expect(computeStatus(before)).toBe("Ready for QA");
      const approved = { ...before, ...planPartUpdate(before, { qa: "approve" }, "ui").set } as PartRow;
      expect(computeStatus(approved)).toBe("In Stock");
      const back = { ...approved, ...planPartUpdate(approved, { qa: "reopen" }, "ui").set } as PartRow;
      expect(computeStatus(back)).toBe("Ready for QA");
      expect(partStatusLabel(back)).toBe("Ready QA");
      expect(back.doneProcess1).toBe(10);
      expect(back.addedProcesses[0]).toMatchObject({ machine: "cnc", done: 10 });
      // The final QA, not the one before the CNC: approving again puts it In Stock.
      expect(planPartUpdate(back, { qa: "approve" }, "ui").set.designState).toBe("In Stock");
    }
    // A part with Process 1 only comes back as before.
    const single = { ...part, designState: "In Stock" } as PartRow;
    expect(computeStatus({ ...single, ...planPartUpdate(single, { qa: "reopen" }, "ui").set } as PartRow)).toBe("Ready for QA");
  });
  it("approves the final QA into In Stock", () => {
    expect(planPartUpdate({ ...part, designState: null, doneProcess1: 2 }, { qa: "approve" }, "ui").set.designState).toBe("In Stock");
  });
  it("fills the first added process from Onshape's Process 2, keeping the rest", () => {
    const three = { ...two, addedProcesses: [bend, { machine: "laser", done: 0, qa: false }] };
    expect(planPartUpdate(three, { process2: "cnc" }, "sync").set.addedProcesses).toEqual([{ ...bend, machine: "cnc" }, three.addedProcesses[1]]);
    expect(planPartUpdate(part, { process2: "cnc" }, "sync").set.addedProcesses).toEqual([{ machine: "cnc", done: 0, qa: false, qaDone: false }]);
  });
  it("skips a numbered status the part has no process for", () => {
    expect(planPartUpdate(part, { status: "Released P2" }, "ui").set.designState).toBeUndefined();
    expect(partChangesSchema.safeParse({ status: "Released P2+" }).success).toBe(false);
  });
  it("sends an arrived COTS part to QA, not one taken from the shelf", () => {
    const ordered: PartRow = { ...part, classification: "cots", designState: "In Route" };
    expect(planPartUpdate(ordered, { status: "In Stock" }, "ui").set.cotsQa).toBe(true);
    expect(planPartUpdate(ordered, { status: "In Stock", fromShelfPrompt: true }, "ui").set.cotsQa).toBeUndefined();
    expect(planPartUpdate({ ...ordered, cotsQa: true }, { qa: "approve" }, "ui").set.cotsQa).toBe(false);
  });
  it("a part bought as its Process 1 arrives into QA", () => {
    const bought: PartRow = { ...part, process1: "cots", designState: "In Route", addedProcesses: [{ machine: "cnc", done: 0, qa: false }] };
    const plan = planPartUpdate(bought, { status: "In Stock" }, "ui");
    expect(plan.set).toMatchObject({ designState: null, doneProcess1: 2 });
  });
  it("a part bought as its Process 1 counted In Stock from the shelf still goes to its machining (BOM-8)", () => {
    const bought: PartRow = { ...part, process1: "cots", designState: "In Order List", addedProcesses: [{ machine: "cnc", done: 0, qa: false }] };
    for (const flag of [{ fromStock: true as const }, { fromShelfPrompt: true as const }]) {
      const after = { ...bought, ...planPartUpdate(bought, { status: "In Stock", ...flag }, "ui").set };
      expect(after).toMatchObject({ designState: null, doneProcess1: 2 });
      expect(after.addedProcesses[0]).toMatchObject({ machine: "cnc", done: 0, qaDone: true });
      expect(computeStatus(after)).not.toBe("In Stock");
    }
    // Nothing after the bought step: In Stock is the end.
    const only: PartRow = { ...bought, addedProcesses: [] };
    expect(computeStatus({ ...only, ...planPartUpdate(only, { status: "In Stock", fromStock: true }, "ui").set })).toBe("In Stock");
  });
});

describe("assembly and In Robot (Harel, 2026-12-13)", () => {
  const inStock: PartRow = { ...part, designState: "In Stock" };
  it("sends only a done part to assembly", () => {
    expect(planPartUpdate(part, { sendToAssembly: true }, "ui").set.assemblySentAt).toBeUndefined();
    expect(planPartUpdate(inStock, { sendToAssembly: true }, "ui").set.assemblySentAt).toBeInstanceOf(Date);
  });
  it("counts copies into the robot up to the quantity, sending the part to assembly", () => {
    const { set } = planPartUpdate(inStock, { add: { inRobot: 5 } }, "ui");
    expect(set.inRobot).toBe(2);
    expect(set.assemblySentAt).toBeInstanceOf(Date);
  });
  it("takes the part out of the robot on a status pick", () => {
    const inRobot: PartRow = { ...inStock, inRobot: 2, assemblySentAt: new Date() };
    const back = planPartUpdate(inRobot, { status: "In Stock" }, "ui").set;
    expect(back.inRobot).toBe(0);
    expect(back.assemblySentAt).toBeUndefined();
    const remade = planPartUpdate(inRobot, { status: "Reproduction" }, "ui").set;
    expect(remade).toMatchObject({ inRobot: 0, assemblySentAt: null });
  });
  it("counts no more in the robot than CAD asks for now", () => {
    const inRobot: PartRow = { ...inStock, quantity: 4, inRobot: 4, assemblySentAt: new Date() };
    expect(planPartUpdate(inRobot, { quantity: 2 }, "sync").set).toMatchObject({ quantity: 2, inRobot: 2 });
    expect(planPartUpdate(inRobot, { quantity: 6 }, "sync").set.inRobot).toBeUndefined();
    // Back at work for the 2 more: the 4 stay in, also while the shop moves it on (Harel, 2026-12-29).
    const more = planPartUpdate(inRobot, { quantity: 6, status: "Secondary Production" }, "sync").set;
    expect(more).not.toHaveProperty("inRobot");
    const reopened = { ...inRobot, ...more } as PartRow;
    expect(planPartUpdate(reopened, { status: "In Stock" }, "ui").set).not.toHaveProperty("inRobot");
    expect(planPartUpdate(reopened, { status: "Reproduction" }, "ui").set.inRobot).toBe(0);
  });
  it("taking it off the Assembly page clears its count", () => {
    const inRobot: PartRow = { ...inStock, inRobot: 1, assemblySentAt: new Date() };
    expect(planPartUpdate(inRobot, { sendToAssembly: false }, "ui").set).toMatchObject({ inRobot: 0, assemblySentAt: null });
  });
});

// A − / + tap that only steps counts skips the per-tap re-render (PERF-7); anything else doesn't.
describe("isCounterOnly", () => {
  it("is true for steps alone", () => {
    expect(isCounterOnly({ add: { doneProcess1: 1 } })).toBe(true);
    expect(isCounterOnly({ addAt: { process: 2, delta: -1 } })).toBe(true);
    expect(isCounterOnly({ add: { stockCount: 1, inRobot: 1 } })).toBe(true);
  });
  it("is false with a status, another field or nothing", () => {
    expect(isCounterOnly({ add: { stockCount: 1 }, status: "In Stock", fromStock: true })).toBe(false);
    expect(isCounterOnly({ add: { postDone: 1 }, qaHeld: true })).toBe(false);
    expect(isCounterOnly({ doneProcess1: 2 })).toBe(false);
    expect(isCounterOnly({})).toBe(false);
    expect(isCounterOnly({ add: { doneProcess1: 1 }, status: undefined })).toBe(true);
  });
});
