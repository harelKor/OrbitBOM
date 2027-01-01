import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { DrawingEdits } from "@/db/schema";
import { readBodies } from "./brep";
import { drawingJobs, startLines, type PartJobs } from "./jobs";
import { applyEdits, partDrawing } from "./layout";
import { readPart } from "./read";
import { walk } from "./walk";

const fixture = (kind: string) => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/plate.${kind}.json.gz`, import.meta.url))).toString());
const part = readPart(readBodies(fixture("bodydetails"), fixture("tessellatededges"))[0])!;
const base = partDrawing(part, { name: "" });

describe("what a drawing asks of whoever makes it", () => {
  it("finds the taps and the sizes QA checks", () => {
    const got = drawingJobs(part, base, {});
    expect(got.jobs.some((j) => j.kind === "tap" && /M\d/.test(j.text))).toBe(true);
    expect(got.sizes.length).toBeGreaterThan(0);
    expect(new Set(got.sizes).size).toBe(got.sizes.length);
  });

  it("sees a countersink written by hand, or only in the processes", () => {
    const edits: DrawingEdits = { after: { "dim:thickness": "countersunk both sides" } };
    expect(drawingJobs(part, applyEdits(base, edits), edits).jobs.filter((j) => j.kind === "sink")).toHaveLength(1);
    expect(drawingJobs(part, base, {}).jobs.some((j) => j.kind === "sink")).toBe(false);
    expect(drawingJobs(part, base, {}, ["cnc", "countersunk"]).jobs.filter((j) => j.kind === "sink")).toHaveLength(1);
  });

  it("warns before Start only of what the parts have", () => {
    const of = (over: Partial<PartJobs>): PartJobs => ({ jobs: [], sizes: [], ...over });
    expect(startLines([of({ jobs: [{ kind: "tap", text: "M4" }] })])).toEqual([]);
    expect(startLines([of({ bothFaces: true }), of({ jobs: [{ kind: "sink", text: "" }, { kind: "fit", text: "Light press fit for 608" }, { kind: "fit", text: "2× Light press fit for R8" }] })])).toEqual([
      { key: "faces" },
      { key: "sinks" },
      { key: "fits", fits: [{ name: "Light press", leave: "−0.05" }] },
    ]);
  });
});

it("walks a sheet view by view, every size once, each place on the sheet", () => {
  const stops = walk(base);
  const ids = stops.flatMap((s) => (s.id ? [s.id] : []));
  expect(new Set(ids).size).toBe(ids.length);
  expect(new Set(ids)).toEqual(new Set([...base.dims, ...base.notes].map((x) => x.id)));
  expect(stops[0]).toMatchObject({ id: null, n: 1 });
  for (const { near } of stops) {
    expect(near.x1).toBeGreaterThan(near.x0);
    expect(near.y1).toBeGreaterThan(near.y0);
  }
});
