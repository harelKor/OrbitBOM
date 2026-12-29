import { describe, expect, it } from "vitest";
import { applyEdits, NO_FACTS, shortRows, suggestBatches, type OpenBatch, type ShelfFact, type SuggestFacts, type SuggestPart } from "./suggestBatches";

type P = SuggestPart & { batch?: string };
const part = (id: string, more: Partial<P> = {}): P => ({ id, displayName: id, classification: "inhouse", quantity: 1, designState: "Released", process1: "laser", doneProcess1: 0, addedProcesses: [], qaHeld: false, cotsQa: false, material: "3mm 6061-T6", inventoryItemId: "i3", systemName: "Arm", ...more });
const many = (n: number, more: Partial<P> = {}, name = "p") => Array.from({ length: n }, (_, i) => part(`${name}${String(i + 1).padStart(2, "0")}`, more));
const sheet = (x: number, y: number, count: number, size = `p${x}x${y}`) => ({ size, label: size, share: "", x, y, count });
const plate = (full: number, pieces = full ? [sheet(1000, 500, full)] : []): ShelfFact => ({ name: "3mm 6061-T6", kind: "plate", full, rest: 0, pieces });
const facts = (shelf: SuggestFacts["shelf"], sizes: Record<string, [number, number]> = {}): SuggestFacts => ({ shelf, parts: Object.fromEntries(Object.entries(sizes).map(([id, [w, h]]) => [id, { size: { w, h } }])) });
const batch = (id: string, more: Partial<OpenBatch> = {}): OpenBatch => ({ id, machine: "laser", priority: "normal", createdAt: "2026-12-28T10:00:00Z", gcode: null, ...more });
const suggest = (parts: P[], more: { facts?: SuggestFacts; needs?: Parameters<typeof suggestBatches>[0]["needs"]; open?: OpenBatch[]; machine?: string } = {}) =>
  suggestBatches({ parts: parts.filter((p) => !p.batch), open: more.open ?? [], membersOf: (id) => parts.filter((p) => p.batch === id), facts: more.facts ?? NO_FACTS, needs: more.needs ?? {}, machine: more.machine });
const shape = (r: ReturnType<typeof suggest>) => r.rows.map((x) => [x.machine, x.title, x.ids.join(" ")]);
const cnc = (more = {}) => ({ machine: "cnc", done: 0, qa: false, ...more });

describe("Suggest batches", () => {
  it("puts one machine and one stock in a batch, a part alone on its stock last", () => {
    const parts = [part("solo", { material: "5mm 6061-T6", inventoryItemId: "i5" }), part("a"), part("b"), part("c", { process1: "cnc" }), part("d", { process1: "cnc" })];
    const r = suggest(parts);
    expect(shape(r)).toEqual([["cnc", "3mm 6061-T6", "c d"], ["laser", "3mm 6061-T6", "a b"], ["laser", "5mm 6061-T6", "solo"]]);
    // The same parts in another order give the same answer, keys too.
    expect(suggest([...parts].reverse())).toEqual(r);
    expect(suggest(parts, { machine: "cnc" }).rows).toHaveLength(1);
  });

  it("takes only what waits: nothing started, finished, printed, bought, or already in a batch", () => {
    const parts = [
      part("ok"),
      part("making", { designState: "In Process 1" }),
      part("counted", { quantity: 4, doneProcess1: 2, designState: null }),
      part("made", { designState: "Ready for QA" }),
      part("new", { designState: "Not Started" }),
      part("coded", { designState: "Gcoded" }),
      part("printed", { process1: "3d-bambu" }),
      part("factory", { process1: "zivudim" }),
      part("bought", { classification: "cots" }),
      part("packed"),
      part("batched", { batch: "b", designState: "In Process 1" }),
    ];
    const r = suggest(parts, { open: [batch("b")], facts: { shelf: {}, parts: { packed: { size: null, taken: true } } } });
    expect(shape(r)).toEqual([["laser", "3mm 6061-T6", "ok"]]);
    expect(r.blocked).toEqual([]);
  });

  it("counts a part at its second machine there, whatever the shelf holds", () => {
    const next = { quantity: 2, doneProcess1: 2, designState: null };
    const r = suggest([part("on", { ...next, addedProcesses: [cnc()] }), part("checked", { ...next, addedProcesses: [cnc({ qa: true, qaDone: true })] }), part("in QA", { ...next, addedProcesses: [cnc({ qa: true })] })], { facts: facts({ i3: plate(0) }) });
    expect(shape(r)).toEqual([["cnc", "3mm 6061-T6", "checked on"]]);
    expect(r.blocked).toEqual([]);
  });

  it("keeps what QA sent back in a batch of its own, first", () => {
    const r = suggest([part("a"), part("b"), part("bad", { designState: "Reproduction" }), part("fix", { designState: "Secondary Production", process1: "cnc" })]);
    expect(r.rows.map((x) => [x.ids.join(" "), x.again])).toEqual([["fix", true], ["bad", true], ["a b", false]]);
  });

  it("orders by priority, then by what waits for the parts", () => {
    const stock = (n: number) => ({ material: `${n}mm`, inventoryItemId: `i${n}` });
    const parts = [...many(2, stock(1), "plain"), ...many(2, stock(2), "needed"), part("urgent", { ...stock(3), priority: "critical" }), part("with", stock(3))];
    const r = suggest(parts, { needs: { needed02: { lastFor: 1, steps: 1, first: 3 } } });
    expect(r.rows.map((x) => [x.title, x.priority])).toEqual([["3mm", "critical"], ["2mm", "normal"], ["1mm", "normal"]]);
    expect(r.rows[1].ids).toEqual(["needed02", "needed01"]);
  });

  it("splits a long list by system, at most 12 in each", () => {
    const parts = [...many(8, { systemName: "Arm" }, "arm"), ...many(6, { systemName: "Climber" }, "climb"), ...many(3, { systemName: "Intake" }, "in")];
    const rows = suggest(parts).rows.map((r) => r.ids);
    expect(rows.map((ids) => [...new Set(ids.map((id) => id.slice(0, -2)))].join("+"))).toEqual(["arm+in", "climb"]);
    // One system alone: about even, not 12 and 2.
    expect(suggest(many(14)).rows.map((r) => r.ids.length)).toEqual([7, 7]);
    expect(suggest(many(12)).rows).toHaveLength(1);
  });

  it("splits by what fits on the biggest sheet, when the sizes are known", () => {
    const parts = many(4);
    const sizes = Object.fromEntries(parts.map((p) => [p.id, [450, 450] as [number, number]]));
    expect(suggest(parts, { facts: facts({ i3: plate(3) }, sizes) }).rows.map((r) => r.ids.length)).toEqual([2, 2]);
    // One that isn't measured: nothing to go by.
    delete sizes.p01;
    expect(suggest(parts, { facts: facts({ i3: plate(3) }, sizes) }).rows).toHaveLength(1);
    // More copies than a sheet takes still make a batch.
    expect(suggest([part("big", { quantity: 5 })], { facts: facts({ i3: plate(3) }, { big: [450, 450] }) }).rows).toHaveLength(1);
  });

  it("says why a part can't start", () => {
    const r = suggest(
      [
        part("bare", { material: " ", inventoryItemId: null }),
        part("shaft", { process1: "lathe", material: "Hex", inventoryItemId: null }),
        part("drawn", { process1: "lathe", material: "Hex", inventoryItemId: null, hasDrawing: true }),
        part("filed", { process1: "lathe", material: "Hex", inventoryItemId: null, files: [{ type: "drawing" }] }),
        // Its laser work doesn't wait for the lathe's drawing.
        part("later", { addedProcesses: [{ machine: "lathe", done: 0, qa: false }] }),
        part("lost", { process1: null }),
        part("none", { material: "8mm", inventoryItemId: "i8" }),
        part("long", {}),
      ],
      { facts: facts({ i3: plate(1), i8: plate(0) }, { long: [1200, 40], later: [100, 40] }) },
    );
    expect(r.blocked.map((b) => [b.reason, b.stock, b.ids.join(" ")])).toEqual([
      ["material", null, "bare"],
      ["drawing", null, "shaft"],
      ["machine", null, "lost"],
      ["shelf", "8mm", "none"],
      ["size", "3mm 6061-T6", "long"],
    ]);
    expect(shape(r).map((x) => x[2])).toEqual(["drawn filed", "later"]);
  });

  it("a part sent back to be changed needs no sheet; one made again does", () => {
    const r = suggest([part("fix", { designState: "Secondary Production" }), part("again", { designState: "Reproduction" })], { facts: facts({ i3: plate(0) }) });
    expect(r.rows.map((x) => x.ids.join(" "))).toEqual(["fix"]);
    expect(r.blocked.map((b) => b.ids.join(" "))).toEqual(["again"]);
  });

  it("tells one typed material at two thicknesses apart by the parts' shape", () => {
    const typed = { material: "6061-T6", inventoryItemId: null };
    const auto = (t: number) => ({ size: null, auto: { key: `plate|6061-T6|${t}`, title: `6061-T6 ${t}mm plate` } });
    const f: SuggestFacts = { shelf: {}, parts: { a: auto(3), b: auto(5), c: auto(3) } };
    expect(shape(suggest([part("a", typed), part("b", typed), part("c", typed)], { facts: f }))).toEqual([["laser", "6061-T6 3mm plate", "a c"], ["laser", "6061-T6 5mm plate", "b"]]);
    // Once the name is an item's, it is one stock.
    expect(suggest([part("a", typed), part("b", { ...typed, inventoryItemId: "i" })], { facts: f }).rows).toHaveLength(1);
  });

  it("adds to a batch nobody started, only when it's more of the same with room for all", () => {
    const old = many(4, { batch: "b" }, "old");
    const into = (parts: P[], b: Partial<OpenBatch> = {}) => suggest(parts, { open: [batch("b", b)] }).rows.map((r) => r.into);
    expect(into([...old, ...many(3)])).toEqual(["b"]);
    expect(into([...old, ...many(9)])).toEqual([null]);
    expect(into([...old, part("x", { material: "5mm" })])).toEqual([null]);
    expect(into([...old, part("x", { process1: "cnc" })])).toEqual([null]);
    expect(into([...old, part("x", { designState: "Reproduction" })])).toEqual([null]);
    expect(into([...old, part("on it", { batch: "b", designState: "In Process 1" }), part("x")])).toEqual([null]);
    expect(into([...old, part("x")], { gcode: {} })).toEqual([null]);
    expect(into([...old, part("x")], { onshapeLayoutUrl: "https://x" })).toEqual([null]);
    expect(into([...old, part("x")], { stock: { lines: [{}] } })).toEqual([null]);
  });

  it("keeps the lead's changes: a part out, a part moved within its stock, a row off", () => {
    const { rows } = suggest([...many(14), part("other", { material: "5mm", inventoryItemId: "i5" })]);
    const [one, two, other] = rows;
    const edit = (e: Partial<Parameters<typeof applyEdits>[1]>) => applyEdits(rows, { out: new Set(), moved: {}, off: new Set(), ...e });
    const moved = edit({ moved: { p01: two.key, p02: other.key }, out: new Set(["p03"]) });
    expect(moved.map((r) => r.taking.length)).toEqual([5, 8, 1]);
    expect(moved[0].ids).toContain("p03");
    expect(moved[1].taking).toContain("p01");
    expect(moved[0].taking).toContain("p02");
    expect(edit({ off: new Set([one.key]), out: new Set(["other"]) }).map((r) => r.on)).toEqual([false, true, false]);
    // Every part moved away: the row is gone.
    expect(edit({ moved: Object.fromEntries(one.ids.map((id) => [id, two.key])) })).toHaveLength(2);
  });

  it("says which rows the shelf has too little for, after the rows above took theirs", () => {
    const parts = many(4);
    const sizes = Object.fromEntries(parts.map((p) => [p.id, [450, 450] as [number, number]]));
    const f = facts({ i3: plate(1) }, sizes);
    const rows = suggest(parts, { facts: f }).rows;
    const edits = { out: new Set<string>(), moved: {}, off: new Set<string>() };
    const partOf = (id: string) => parts.find((p) => p.id === id);
    expect([...shortRows(applyEdits(rows, edits), partOf, f)]).toEqual([rows[1].key]);
    expect(shortRows(applyEdits(rows, { ...edits, off: new Set([rows[0].key]) }), partOf, f).size).toBe(0);
    expect(shortRows(applyEdits(rows, edits), partOf, facts({ i3: plate(2) }, sizes)).size).toBe(0);
  });
});
