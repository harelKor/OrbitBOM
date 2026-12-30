import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import type { DrawingEdits } from "@/db/schema";
import { readBodies } from "./brep";
import { checksLeft, drawingChecks, qaMarks, toggleQaMark } from "./checks";
import { applyEdits, dimRect, noteBox, partDrawing } from "./layout";
import { sliced } from "./fixtures/turned";
import { type Part, readPart } from "./read";

const fixture = (name: string, kind: string) => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/${name}.${kind}.json.gz`, import.meta.url))).toString());
const part = (name: string) => readPart(readBodies(fixture(name, "bodydetails"), fixture(name, "tessellatededges"))[0])!;
const open = (p: Part, edits: DrawingEdits, machines: string[]) => drawingChecks(p, edits, machines).filter((c) => !c.done).map((c) => c.id);

it("ticks what a new plate drawing shows and leaves tolerances and fits to a member", () => {
  const p = part("plate");
  expect(open(p, {}, ["laser"])).toEqual(["tolerances", "fits"]);
  expect(checksLeft(p, { checks: ["tolerances", "fits"] }, ["laser"])).toBe(0);
});

it("unticks a line when its dimension or note is hidden, and takes a hand tick instead", () => {
  const p = part("plate");
  const base = partDrawing(p, { name: "" });
  const tap = base.notes.find((n) => n.kind === "tap")!.id;
  expect(open(p, { hidden: ["dim:thickness", "dim:overall-y", "tool", tap] }, ["laser"])).toEqual(["thickness", "overall", "holes", "tool", "tolerances", "fits"]);
  expect(open(p, { hidden: [tap], checks: ["holes"] }, ["laser"])).not.toContain("holes");
  // A countersunk plate has to say so.
  expect(open(p, {}, ["laser", "countersunk"])).toContain("holes");
  expect(open(p, { after: { "dim:thickness": "countersunk both sides" } }, ["laser", "countersunk"])).not.toContain("holes");
});

it("doesn't tick the smallest endmill for a square inside corner a router can't cut", () => {
  // 100 × 60 × 6 with one corner taken out: one inside corner, five outside ones.
  const notched = readPart(sliced([{ len: 6, outline: [[0, 0], [100, 0], [100, 60], [50, 60], [50, 30], [0, 30]] }]).body)!;
  expect(notched).toMatchObject({ kind: "plate", sharp: 1 });
  expect(open(notched, {}, ["cnc"])).toContain("tool");
  expect(drawingChecks(notched, {}, ["cnc"]).find((c) => c.id === "tool")?.hint).toContain("1 square inside corner");
  expect(open(notched, { checks: ["tool"] }, ["cnc"])).not.toContain("tool");
  expect(open(notched, {}, ["laser"])).not.toContain("tool");
  // Rounded corners and a plain rectangle have none.
  expect(part("plate")).not.toHaveProperty("sharp");
  expect(readPart(sliced([{ len: 6, outline: [[0, 0], [100, 0], [100, 60], [0, 60]] }]).body)).not.toHaveProperty("sharp");
});

it("each part type has its own lines", () => {
  const ids = (p: Part, machines: string[]) => drawingChecks(p, {}, machines).map((c) => c.id);
  expect(ids(part("square-tube"), ["laser"])).toEqual(["size", "length", "holes", "tool", "tolerances", "fits"]);
  expect(open(part("square-tube"), {}, ["laser"])).toEqual(["tolerances", "fits"]);
  expect(ids(part("hex-shaft"), ["lathe"])).toEqual(["step-diameters", "step-lengths", "bores", "caliper", "tolerances", "fits"]);
  expect(ids(part("plate"), ["cots", "laser"]).at(-1)).toBe("original");
});

it("an overall size a member drew by hand isn't drawn twice", () => {
  const p = part("plate");
  if (p.kind !== "plate") throw new Error("not a plate");
  const base = partDrawing(p, { name: "" });
  const mine = { dims: [{ id: "d1", a: { v: "front", p: [0, 0] as [number, number] }, b: { v: "front", p: [p.front.w, 0] as [number, number] }, dir: "h" as const, off: 12 }] };
  expect(applyEdits(base, mine).dims.map((d) => d.id)).toEqual(["dim:thickness", "dim:overall-y", "d1"]);
  expect(open(p, mine, ["laser"])).not.toContain("overall");
});

it("the overall sizes sit clear of the notes and inside the sheet", () => {
  const d = partDrawing(part("plate"), { name: "" });
  for (const dim of d.dims) {
    const r = dimRect(dim);
    expect(r.x0 > 10 && r.x1 < d.sheet.w - 10 && r.y0 > 10 && r.y1 < d.sheet.h - 10).toBe(true);
    for (const n of d.notes) {
      const { rect: b } = noteBox(n.text, n.at);
      expect(r.x0 < b.x1 && r.x1 > b.x0 && r.y0 < b.y1 && r.y1 > b.y0, `${dim.id} over ${n.id}`).toBe(false);
    }
  }
});

it("sends overall sizes, tolerances and fits to QA, and lets a member take one off", () => {
  const p = part("plate");
  const base = partDrawing(p, { name: "" });
  const fit = base.notes.find((n) => n.kind === "fit")!.id;
  const marks = (e: DrawingEdits) => qaMarks(applyEdits(base, e), e);
  expect(marks({})).toEqual(["dim:thickness", fit]);
  const off = toggleQaMark(applyEdits(base, {}), {}, "dim:thickness");
  expect(marks(off)).not.toContain("dim:thickness");
  expect(marks(toggleQaMark(applyEdits(base, off), off, "dim:thickness"))).toContain("dim:thickness");
  // Cut straight from the CAD: only when someone gave it a tolerance or marked it.
  expect(marks({ qa: ["dim:overall-x"] })).toContain("dim:overall-x");
  expect(marks({ tol: { "dim:overall-y": [0.1, -0.1] } })).toContain("dim:overall-y");
  const tap = base.notes.find((n) => n.kind === "tap")!.id;
  expect(marks({ qa: [tap] })).toContain(tap);
  expect(marks({ tol: { [tap]: [0.1, -0.1] } })).toContain(tap);
});

it("checks a toleranced size on an added section view at QA, once the view is laid out with the sheet", async () => {
  const { pocketPlate } = await import("./fixtures/pocketPlate");
  const { sectionView } = await import("./section");
  const { extraViews } = await import("./extra");
  const { layoutFor } = await import("./layout");
  const { body, mesh } = pocketPlate();
  const p = readPart(body)!;
  const s = sectionView(mesh, body, [0, -1, 0], [1, 0, 0], -30);
  const extra: DrawingEdits["extra"] = [{ key: "addx", dir: [0, -1, 0], right: [1, 0, 0], sec: { ...s, name: "A", rev: "r" } }];
  const edits: DrawingEdits = { extra, views: { addx: { cx: 150, cy: 120, s: 1 } }, dims: [{ id: "dim:add:1", a: { v: "addx", p: [0, 0] }, b: { v: "addx", p: [0, 5] }, dir: "v", off: -8 }], tol: { "dim:add:1": [-0.02, 0.02] } };
  const marks = (extras?: ReturnType<typeof extraViews>) => qaMarks(applyEdits(layoutFor(p, { name: "" }, edits, extras), edits), edits);
  expect(marks(extraViews(null, extra))).toContain("dim:add:1");
  // Without its view the size can't be placed.
  expect(marks()).not.toContain("dim:add:1");
  expect(() => drawingChecks(p, edits, ["cnc"], extraViews(null, extra))).not.toThrow();
});
