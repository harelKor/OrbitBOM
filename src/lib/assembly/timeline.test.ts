import { describe, expect, it } from "vitest";
import type { ViewerModel } from "@/components/viewer/types";
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import { freeJobs } from "./free";
import { ROBOT } from "./groups";
import { makeReadiness } from "./ready";
import type { PartStock } from "./stock";
import { beatsOf, byStep, stepOfCopies } from "./timeline";
import { makeBook } from "./view";
import { nextRows } from "./working";

const A = "0b5c2a4e-1111-4222-8333-944455556666";
const B = "0b5c2a4e-1111-4222-8333-944455557777";
const step = (id: string, over: Partial<AssemblyStep> = {}): AssemblyStep => ({ id, systemId: A, subCode: null, position: 0, kind: "step", subRef: null, systemRef: null, title: id, body: "", critical: false, partKeys: [`p-${id}`], stepRefs: [], camera: null, imageKey: null, imageUrl: null, tick: null, ...over });
const job = (en: string) => ({ en, he: "" });
const stock: PartStock = { have: 1, inStock: true, inRobot: 0, made: 0, status: "In Stock", where: { kind: "qa" }, due: null, item: null, place: null, sent: false };
const at = (time: string) => ({ by: "Noa", at: `2027-02-04T${time}:00Z` });

function page(steps: AssemblyStep[], subItems?: AssemblyData["subItems"]) {
  const list = steps.map((s, position) => ({ ...s, position }));
  const parts = list.flatMap((s) => s.partKeys.map((key): AssemblyPart => ({ key, id: `${s.id}-${key}`, systemId: s.systemId ?? B, name: key, number: null, qty: 1, sub: s.subCode, cots: false, thumbUrl: null, stock })));
  const data: AssemblyData = { systems: [{ id: A, name: "Arm" }, { id: B, name: "Base" }], parts, subs: [{ systemId: A, code: "n1", name: "Gearbox" }], steps: list, ...(subItems && { subItems }) };
  const book = makeBook(data);
  return { book, ready: makeReadiness(book, data) };
}
const GEARBOX = step("gearbox", { kind: "sub", subRef: "n1", partKeys: [] });
const names = (x: { step: AssemblyStep }[]) => x.map((b) => b.step.id);

describe("the whole build as one line", () => {
  it("goes through the places under it, the done ones by when they were ticked", () => {
    const { book } = page([step("arm", { systemId: null, kind: "system", systemRef: A, partKeys: [] }), step("a"), GEARBOX, step("b"), step("g1", { subCode: "n1", tick: at("12:00") }), step("g2", { subCode: "n1", tick: at("10:00") }), step("base", { systemId: B, tick: at("11:00") })]);
    const line = beatsOf(book, ROBOT);
    expect(names(line.beats)).toEqual(["g2", "base", "g1", "gearbox", "a", "b", "arm"]);
    expect(line.done).toBe(4); // the gearbox is in with its last step
    expect(names(beatsOf(book, { systemId: A, sub: "n1" }).beats)).toEqual(["g2", "g1"]);
  });
  it("gives each copy to the step that puts it in", () => {
    const { book } = page([step("a", { partKeys: ["d:bolt"] }), step("b", { partKeys: ["d:bolt#two"] }), GEARBOX, step("g1", { subCode: "n1", partKeys: ["d:nut"] }), step("base", { systemId: B, partKeys: ["d:bolt"] })], [{ systemId: A, item: "d:nut#in", code: "n1" }]);
    const place = (k: string, o: string, g: number) => ({ k, o, g, s: 0, t: [] });
    const model = { studios: ["x"], groups: [{ name: "Arm", systemIds: [A] }, { name: "Base", systemIds: [B] }], placements: [place("d:bolt", "one", 0), place("d:bolt", "two", 0), place("d:bolt", "one", 1), place("d:nut", "in", 0), place("d:nut", "out", 0)] } as unknown as ViewerModel;
    const steps = stepOfCopies(book, beatsOf(book, ROBOT).beats, model);
    expect(steps).toEqual(["a", "b", "base", "g1", null]);
    expect(byStep(model, steps).placements.map((p) => p.k)).toEqual(["d:bolt#a", "d:bolt#b", "d:bolt#base", "d:nut#g1", "d:nut#"]);
  });
});

describe("a job for whoever is free", () => {
  const STEPS = [
    step("lamp", { job: job("Lamp"), needs: [] }),
    step("frame", { job: job("Frame"), needs: [] }),
    step("square", { job: job("Frame"), needs: ["frame"] }),
    step("wheel", { job: job("Wheel"), needs: ["square"] }),
    step("cover", { job: job("Cover"), needs: ["wheel"] }),
    GEARBOX,
    step("motor", { job: job("Motor"), needs: ["gearbox"] }),
    step("g1", { subCode: "n1" }),
  ];
  const offer = (steps: AssemblyStep[]) => {
    const { book, ready } = page(steps);
    const who = (s: AssemblyStep) => s.working ?? null;
    const r = ready.place({ systemId: A, sub: null });
    return freeJobs(book, nextRows(r.now, who, "me", r.soon), who).map((j) => [j.row.step.id, j.steps.length, j.opens]);
  };
  it("is the one most steps wait for, a sub-assembly through the step that puts it in", () => {
    expect(offer(STEPS)).toEqual([["frame", 2, 2], ["g1", 1, 1], ["lamp", 1, 0]]);
  });
  it("is never at a bench somebody is at", () => {
    expect(offer(STEPS.map((s) => (s.id === "square" ? { ...s, working: { id: "noa", by: "Noa", since: "" } } : s)))).toEqual([["g1", 1, 1], ["lamp", 1, 0]]);
  });
});
