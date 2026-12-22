import { expect, it } from "vitest";
import { getsDrawing, mustHaveDrawing, partKind } from "./kind";

it("goes by how a part is made, then what it's made from", () => {
  const kind = (machines: string[], category: string | null = null, cots = false) => partKind({ cots, machines, category });
  expect(kind(["laser"], "aluminum-plates")).toBe("plate");
  expect(kind(["laser"], "square-tubes")).toBe("tube");
  expect(kind(["laser", "lathe"], "round-tubes")).toBe("turned");
  expect(kind(["manual-mill"], "shafts")).toBe("turned");
  expect(kind(["3d-aran"], "filament")).toBe("print");
  expect(kind([], "gears", true)).toBe("bought");
  expect(kind(["cots"], "gears")).toBe("bought");
  expect(kind(["cots", "cnc"], "gears")).toBeNull();
  expect(kind(["cnc"], "cylinders-blocks")).toBeNull();
});

it("machined parts get drawings; only a lathe part must have one", () => {
  const p = (process1: string | null, classification = "inhouse", added: string[] = []) => ({ classification, process1, addedProcesses: added.map((machine) => ({ machine, done: 0, qa: false })) });
  expect(getsDrawing(p("laser"))).toBe(true);
  expect(getsDrawing(p("3d-bambu"))).toBe(false);
  expect(getsDrawing(p("laser", "cots"))).toBe(false);
  expect(getsDrawing(p("cots"))).toBe(false);
  expect(getsDrawing(p("cots", "inhouse", ["cnc"]))).toBe(true);
  expect(mustHaveDrawing(p("laser", "inhouse", ["lathe"]))).toBe(true);
  expect(mustHaveDrawing(p("laser"))).toBe(false);
});
