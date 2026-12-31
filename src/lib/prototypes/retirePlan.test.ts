import { describe, expect, it } from "vitest";
import { planPartUpdate, type Saved } from "@/lib/parts/changes";
import { fabStage } from "@/lib/fab";
import { computeStatus } from "@/lib/status";
import { retireChanges, unitsHeld, whatStops, type RetirePart } from "./retirePlan";

const base = {
  classification: "inhouse",
  quantity: 4,
  designState: null,
  process1: "cnc",
  doneProcess1: 0,
  postDone: 0,
  addedProcesses: [],
  qaHeld: false,
  cotsQa: false,
  inventoryItemId: "i",
  orderQty: null,
  takenQty: 0,
  inRobot: 0,
  assemblySentAt: null,
  overriddenFields: [],
  fabricators: {},
} as unknown as RetirePart & Saved;
const made = (over: Partial<Saved>) => ({ ...base, ...over }) as RetirePart & Saved;
const bought = (designState: string | null, over: Partial<Saved> = {}) => made({ classification: "cots", process1: null, designState, ...over });
// The part as it is saved after Retire.
const after = (p: RetirePart & Saved, back = false) => ({ ...p, ...planPartUpdate(p, retireChanges(p, back), "ui").set }) as RetirePart & Saved;

describe("whatStops", () => {
  it("stops what is made, waits for QA or isn't ordered yet", () => {
    expect(whatStops(made({ designState: "Released" }))).toBe("make");
    expect(whatStops(made({ doneProcess1: 2 }))).toBe("make");
    expect(whatStops(made({ designState: "Secondary Production" }))).toBe("make");
    expect(whatStops(made({ doneProcess1: 4 }))).toBe("qa");
    expect(whatStops(bought("In Stock", { cotsQa: true }))).toBe("qa");
    expect(whatStops(bought("Released"))).toBe("order");
    expect(whatStops(bought("In Order List"))).toBe("order");
  });
  it("leaves what is on its way, made or never started", () => {
    expect(whatStops(bought("In Route"))).toBe("way");
    expect(whatStops(made({ designState: "In Factory" }))).toBe("way");
    expect(whatStops(made({ designState: "In Stock" }))).toBeNull();
    expect(whatStops(bought("In Stock"))).toBeNull();
    expect(whatStops(made({}))).toBeNull();
  });
});

describe("retireChanges", () => {
  it("leaves nothing in Shop Fab, Orders or a QA queue", () => {
    const parts = [made({ designState: "Released" }), made({ doneProcess1: 2 }), made({ doneProcess1: 4 }), made({ designState: "Reproduction", doneProcess1: 1 }), bought("Released"), bought("Seen"), bought("In Stock", { cotsQa: true })];
    for (const p of parts) {
      const now = after(p);
      expect(fabStage(now)).toBeNull();
      expect(["Not Started", "In Stock"]).toContain(computeStatus(now));
      expect(whatStops(now)).toBeNull();
    }
  });
  it("holds a bought part's units until it is ticked", () => {
    const p = bought("In Stock");
    expect(unitsHeld(p)).toBe(4);
    expect(retireChanges(p, false)).toEqual({});
    expect(unitsHeld(after(p, true))).toBe(0);
    expect(computeStatus(after(p, true))).toBe("Not Started");
  });
  it("keeps the units already taken for a line that still waited", () => {
    const p = bought("In Order List", { takenQty: 3 });
    expect(unitsHeld(after(p))).toBe(3);
    expect(unitsHeld(after(p, true))).toBe(0);
  });
  it("keeps an order on its way when its taken units go back", () => {
    const now = after(bought("In Route", { takenQty: 1, orderQty: 3 }), true);
    expect(now).toMatchObject({ designState: "In Route", takenQty: 0, orderQty: 3 });
  });
  it("counts no material of a made part as held", () => {
    expect(unitsHeld(made({ designState: "In Stock" }))).toBe(0);
  });
});
