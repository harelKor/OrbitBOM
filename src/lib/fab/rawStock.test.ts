import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES } from "@/config/inventory";
import type { InvCategory } from "@/lib/inventory/categories";
import { cutLengths, nestOnSheets } from "./layout";
import { fromOurStock, groupRawStock, leftToCut, parseCustomSize, planGroup, toOrder, type RawPart, type RawPartRow } from "./rawStock";

const cats: InvCategory[] = DEFAULT_CATEGORIES.map((c) => ({ id: c.id, label: c.label, noun: c.noun, group: c.group, sheet: !!c.sheet, image: null, defaultLocationId: null, fields: c.fields }));

const row = (id: string, over: Partial<RawPartRow> = {}): RawPartRow => ({
  id,
  name: id,
  systemName: "Drive",
  material: null,
  inventoryItemId: null,
  geometry: null,
  classification: "inhouse",
  quantity: 1,
  designState: null,
  process1: null,
  addedProcesses: [] as { machine: string; done: number; qa: boolean; qaDone?: boolean }[],
  doneProcess1: 0,
  qaHeld: false,
  cotsQa: false,
  ...over,
});

describe("cutLengths", () => {
  it("cuts longest first into the first bar it fits, with a kerf per cut", () => {
    const { bars, tooLong } = cutLengths(
      [
        { partId: "a", length: 600, quantity: 2 },
        { partId: "b", length: 390, quantity: 2 },
        { partId: "c", length: 1200, quantity: 1 },
      ],
      1000,
      3,
    );
    expect(tooLong).toEqual(["c"]);
    // 600 + 3 + 390 = 993 fits a 1000 bar, twice.
    expect(bars).toHaveLength(2);
    expect(bars[0].cuts.map((c) => [c.partId, c.start])).toEqual([
      ["a", 0],
      ["b", 603],
    ]);
  });

  it("needs no kerf after a part that ends the bar", () => {
    expect(cutLengths([{ partId: "a", length: 500, quantity: 2 }], 1003, 3).bars).toHaveLength(1);
    expect(cutLengths([{ partId: "a", length: 500, quantity: 2 }], 1002, 3).bars).toHaveLength(2);
  });
});

describe("cutLengths on bars already there", () => {
  it("fills them in order, leaves out the ones nothing fits on, and only then opens new ones", () => {
    const { bars, tooLong } = cutLengths([{ partId: "a", length: 700, quantity: 3 }, { partId: "long", length: 1800, quantity: 1 }], 1000, 3, [500, 800, 2000]);
    // 1800 fits only the 2000 one; a new bar is too short for it, but it isn't left over.
    expect(tooLong).toEqual([]);
    expect(bars.map((b) => [b.open, b.length, b.cuts.length])).toEqual([
      [1, 800, 1],
      [2, 2000, 1],
      [null, 1000, 1],
      [null, 1000, 1],
    ]);
  });
});

describe("nestOnSheets", () => {
  it("fills sheet after sheet and leaves out parts too big for one", () => {
    const { sheets, tooBig } = nestOnSheets(
      [
        { partId: "a", w: 200, h: 200, quantity: 6 },
        { partId: "big", w: 2000, h: 100, quantity: 1 },
      ],
      500,
      450,
      0,
      0,
    );
    expect(tooBig).toEqual(["big"]);
    // Four 200×200 fit on a 500×450 sheet; six take two.
    expect(sheets.map((s) => s.placements.length)).toEqual([4, 2]);
  });
});

describe("groupRawStock", () => {
  const plate = { id: "i1", name: "3mm 6061 plate", category: "aluminum-plates", specs: { thickness: "3", size: "1000x1200" }, inStock: 1.5, pieces: [] };
  const tube = { id: "i2", name: "Aluminum 40x20x2 box tube", category: "square-tubes", specs: { length: "1500" }, inStock: 2, pieces: [] };
  const pla = { id: "i3", name: "PLA black", category: "filament", specs: {}, inStock: 1, pieces: [] };

  it("groups by linked item, then by material and shape, and skips filament", () => {
    const { groups, uncounted } = groupRawStock(
      [
        row("p1", { inventoryItemId: "i1", quantity: 2, geometry: { shape: { kind: "plate", t: 3, d1: 100, d2: 300 } } }),
        row("p2", { inventoryItemId: "i1", designState: "In Stock", geometry: { bbox: [3, 50, 80] } }),
        row("t1", { inventoryItemId: "i2", geometry: { shape: { kind: "box-tube", d1: 20, d2: 40, wall: 2, length: 700 } } }),
        row("x1", { inventoryItemId: "i3", geometry: { shape: { kind: "plate", t: 3, d1: 10, d2: 10 } } }),
        row("u1", { material: "Polycarbonate", geometry: { shape: { kind: "plate", t: 2, d1: 100, d2: 100 } } }),
        row("u2", { material: "Polycarbonate", geometry: { shape: { kind: "plate", t: 2, d1: 50, d2: 60 } } }),
        row("u3", { material: "Polycarbonate", process1: "3d-bambu", geometry: { shape: { kind: "plate", t: 2, d1: 50, d2: 60 } } }),
        row("n1", { inventoryItemId: "i1" }),
        row("n2", { inventoryItemId: "i1", designState: "In Stock" }),
        row("m1"),
        row("m2", { designState: "In Stock" }),
        row("m3", { material: "Polycarbonate" }),
        row("m4", { process1: "3d-bambu" }),
      ],
      [plate, tube, pla],
      cats,
      { i2: "m1000" },
    );
    expect(groups.map((g) => g.key)).toEqual(["i1", "i2", "auto:plate|Polycarbonate|2"]);
    const [p, t, auto] = groups;
    expect(p.kind).toBe("plate");
    expect(p.size).toBe("p1000x1200");
    expect(p.parts.map((x) => [x.partId, x.w, x.h, x.approx, x.quantity, x.total])).toEqual([
      ["p1", 300, 100, false, 2, 2],
      ["p2", 80, 50, true, 0, 1],
    ]);
    expect(p.full).toBe("p1000x1200");
    expect(p.missing.map((m) => m.partId)).toEqual(["n1"]);
    expect(t).toMatchObject({ kind: "length", size: "m1000" });
    expect(auto.parts.map((x) => x.partId).sort()).toEqual(["u1", "u2"]);
    // Only parts that still need stock are worth a warning, and prints never do.
    expect(uncounted.map((u) => [u.partId, u.reason])).toEqual([
      ["m1", "No material set."],
      ["m3", "No size measured yet: update the robot's 3D model."],
    ]);
  });

  it("adds spares and Robot A's copy of a system it doesn't have yet", () => {
    const geometry = { shape: { kind: "plate" as const, t: 3, d1: 100, d2: 300 } };
    const { groups } = groupRawStock([row("p1", { inventoryItemId: "i1", quantity: 2, designState: "In Stock", geometry, spares: 1 }), row("p2", { inventoryItemId: "i1", quantity: 2, designState: "In Stock", geometry, forTwin: true })], [plate], cats);
    expect(groups[0].parts.map((x) => [x.quantity, x.total, x.spares, x.forTwin])).toEqual([
      [1, 3, 1, 0],
      [2, 4, 0, 2],
    ]);
  });
});

describe("leftToCut", () => {
  const left = (over: Partial<RawPartRow>) => leftToCut(row("p", { quantity: 4, process1: "cnc", ...over }));
  it("counts every copy until the cutting starts", () => {
    expect(["Not Started", "Released", "Gcoded"].map((designState) => left({ designState }))).toEqual([4, 4, 4]);
    expect(left({ designState: "In Process 1" })).toBe(0);
    expect(left({ doneProcess1: 1 })).toBe(0);
    expect(["Post Processing", "Ready for QA", "Secondary Production", "In Stock"].map((designState) => left({ designState }))).toEqual([0, 0, 0, 0]);
  });
  it("needs it all again for a remake", () => {
    expect(left({ designState: "Reproduction" })).toBe(4);
  });
  it("needs only the failed pieces again when QA failed some", () => {
    expect(["Reproduction", "Released"].map((designState) => left({ designState, doneProcess1: 3 }))).toEqual([1, 1]);
    // Cut again, now at Process 2.
    expect(left({ designState: "Released", doneProcess1: 4, addedProcesses: [{ machine: "lathe", done: 3, qa: false }] })).toBe(0);
  });
  it("doesn't ask for a sheet its batch already took", () => {
    const out = (over: Partial<RawPartRow>) => leftToCut(row("p", { quantity: 4, process1: "cnc", ...over }), true);
    expect(["Released", "Gcoded"].map((designState) => out({ designState }))).toEqual([0, 0]);
    expect(out({ designState: "Released", releasedQuantity: 3 })).toBe(1);
    expect(out({ designState: "Reproduction" })).toBe(4);
    expect(out({ designState: "Reproduction", doneProcess1: 3 })).toBe(1);
  });
  it("doesn't ask again at Process 2", () => {
    const added = [{ machine: "lathe", done: 0, qa: false }];
    expect(left({ doneProcess1: 4, addedProcesses: added })).toBe(0);
    expect(left({ doneProcess1: 4, addedProcesses: [{ ...added[0], qa: true }] })).toBe(0);
  });
  it("still needs the copies CAD added after the release", () => {
    expect(left({ designState: "In Stock", releasedQuantity: 3 })).toBe(1);
    expect(left({ designState: "Released", releasedQuantity: 6 })).toBe(6);
  });
  it("waits for Process 2 when Process 1 buys the material", () => {
    const added = [{ machine: "cnc", done: 0, qa: true }];
    expect(left({ process1: "cots", designState: "In Route", addedProcesses: added })).toBe(4);
    expect(left({ process1: "cots", doneProcess1: 4, addedProcesses: added })).toBe(4); // QA before Process 2
    expect(left({ process1: "cots", doneProcess1: 4, addedProcesses: [{ ...added[0], qaDone: true }] })).toBe(4);
    expect(left({ process1: "cots", doneProcess1: 4, addedProcesses: [{ ...added[0], qaDone: true, done: 1 }] })).toBe(0);
  });
});

describe("fromOurStock", () => {
  it("leaves out factories with their own sheets, prints and parts bought on their own card", () => {
    const ours = (over: Partial<RawPartRow>) => fromOurStock(row("p", over));
    expect(["cnc", "laser", "hadasas", null].map((process1) => ours({ process1 }))).toEqual([true, true, true, true]);
    expect(["zivudim", "beth-el", "3d-bambu", "3d-aran"].map((process1) => ours({ process1 }))).toEqual([false, false, false, false]);
    expect(ours({ classification: "cots" })).toBe(false);
    expect(ours({ process1: "cots", orderQty: null })).toBe(false);
    expect(ours({ process1: "cots", orderQty: 0 })).toBe(true);
  });
});

const part = (partId: string, quantity: number, w: number, h = 0): RawPart => ({ partId, name: partId, systemName: "", quantity, total: quantity, forTwin: 0, spares: 0, status: "Released", color: "", w, h, approx: false });
const stock = (sizes: Record<string, number> = {}, over: { full?: string | null; onOrder?: number } = {}) => ({ sizes: Object.entries(sizes).map(([size, onShelf]) => ({ size, label: size, onShelf })), full: null, onOrder: 0, ...over });

describe("planGroup", () => {
  it("lays out only what's left to cut", () => {
    const plan = planGroup({ kind: "length", parts: [part("a", 3, 400), { ...part("b", 0, 400), total: 5 }], ...stock() }, "m1000");
    expect(plan.pieces).toHaveLength(2);
    expect(plan.usage).toBeCloseTo(0.6);
    expect([plan.copies, plan.total]).toEqual([3, 8]);
  });

  it("uses offcuts, then full pieces, then what's on order, then new ones", () => {
    const parts = [part("a", 5, 480, 440)]; // one to a 500×460 piece
    const plan = planGroup({ kind: "plate", parts, ...stock({ p500x460: 1, p520x500: 1, p100x100: 3 }, { full: "p520x500", onOrder: 1 }) }, "p520x500");
    expect(plan.pieces.map((p) => [p.from, p.w, p.h])).toEqual([
      ["shelf", 500, 460],
      ["shelf", 520, 500],
      ["order", 520, 500],
      ["new", 520, 500],
      ["new", 520, 500],
    ]);
    expect([plan.fromShelf, plan.fromOrder, plan.fresh]).toEqual([2, 1, 2]);
  });

  it("does the same with lengths", () => {
    const plan = planGroup({ kind: "length", parts: [part("a", 4, 900)], ...stock({ m2000: 1, m950: 1 }, { full: "m2000", onOrder: 0 }) }, "m2000");
    expect(plan.pieces.map((p) => [p.from, p.w, p.items.length])).toEqual([
      ["shelf", 950, 1],
      ["shelf", 2000, 2],
      ["new", 2000, 1],
    ]);
  });

  it("says which parts no piece can hold", () => {
    expect(planGroup({ kind: "plate", parts: [part("big", 1, 2000, 100)], ...stock({ p500x500: 2 }) }, "p1000x500")).toMatchObject({ tooBig: ["big"], pieces: [] });
  });
});

describe("toOrder", () => {
  const plan = planGroup({ kind: "length", parts: [part("a", 2, 900)], ...stock() }, "m1000");
  it("takes the bigger of the parts' need and the season's, never both", () => {
    expect(toOrder({ full: "m1000", seasonShort: 0 }, plan, "m1000")).toEqual({ count: 2, forSeason: false });
    expect(toOrder({ full: "m1000", seasonShort: 5 }, plan, "m1000")).toEqual({ count: 5, forSeason: true });
  });
  it("leaves the season's need out for another piece size", () => {
    expect(toOrder({ full: "m2000", seasonShort: 5 }, plan, "m1000").count).toBe(2);
  });
});

describe("helpers", () => {
  it("reads typed sizes", () => {
    expect(parseCustomSize("500 x 900", "plate")).toBe("p500x900");
    expect(parseCustomSize("1000", "length")).toBe("m1000");
    expect(parseCustomSize("1000", "plate")).toBeNull();
  });
});

describe("planGroup with real outlines", () => {
  it("nests by the flat size and places each outline inside its box", async () => {
    const { flattenMesh, placePoint } = await import("./layout");
    // An L-shaped 3 mm plate, 200 × 120 (metres, as the mesh files hold them).
    const pts: [number, number][] = [
      [0, 0],
      [200, 0],
      [200, 40],
      [60, 40],
      [60, 120],
      [0, 120],
    ];
    const positions: number[] = [];
    for (const z of [0, 3]) for (const [x, y] of pts) positions.push(x / 1000, y / 1000, z / 1000);
    const n = pts.length;
    const indices: number[] = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5];
    indices.push(...indices.map((i) => i + n));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      indices.push(i, j, j + n, i, j + n, i + n);
    }
    const flat = flattenMesh(new Float32Array(positions), new Uint32Array(indices))!;
    expect([Math.round(flat.w), Math.round(flat.h)]).toEqual([200, 120]);
    const plan = planGroup({ kind: "plate", parts: [part("L", 5, 999, 999)], ...stock() }, "p500x450", new Map([["L", flat]]));
    expect(plan.pieces.flatMap((p) => p.items)).toHaveLength(5);
    for (const it of plan.pieces.flatMap((p) => p.items)) {
      for (const pt of flat.outline) {
        const [x, y] = placePoint(pt, it.place!);
        expect(x).toBeGreaterThanOrEqual(it.x - 0.01);
        expect(x).toBeLessThanOrEqual(it.x + it.w + 0.01);
        expect(y).toBeGreaterThanOrEqual(it.y - 0.01);
        expect(y).toBeLessThanOrEqual(it.y + it.h + 0.01);
      }
    }
  });
});
