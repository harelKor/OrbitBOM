import { describe, expect, it } from "vitest";
import type { CardPart } from "@/components/bom/types";
import type { Batch } from "@/components/fab/fabModel";
import { comingTo, inPost, jobsOf, nextStop, notSetUp, placeOfPart, putAway, stuckFor, toolsFor } from "./workModel";

const proc = (machine: string, over = {}) => ({ machine, done: 0, qa: false, qaDone: false, ...over });
let n = 0;
const part = (over: Partial<CardPart> = {}): CardPart =>
  ({ id: `p${++n}`, systemId: "s1", systemName: "Intake", displayName: `Part ${n}`, onshapeName: null, classification: "inhouse", quantity: 4, designState: "Released", process1: "laser", doneProcess1: 0, addedProcesses: [], postDone: 0, qaHeld: false, cotsQa: false, material: "3mm 6061-T6", groups: [], files: [], ...over }) as unknown as CardPart;
const batch = (over: Partial<Batch> = {}): Batch => ({ id: "b1", name: "Laser 24/12", machine: "laser", madeBy: null, priority: "normal", gcode: null, createdAt: "2026-12-24T10:00:00Z", ...over });
const inB = (id = "b1") => ({ groups: [{ id, name: id, color: null }] });

describe("placeOfPart", () => {
  it("is the machine a part is at now, not every machine it will visit", () => {
    const p = part({ doneProcess1: 3, designState: null, addedProcesses: [proc("cnc")] });
    expect(placeOfPart(p)).toMatchObject({ machine: "laser", state: "doing", made: 3, full: 4 });
  });
  it("moves on to the next machine as something to start there", () => {
    const p = part({ doneProcess1: 4, designState: null, addedProcesses: [proc("countersunk")] });
    expect(placeOfPart(p)).toMatchObject({ machine: "countersunk", state: "todo", n: 2, made: 0 });
  });
  it("waits for QA between machines, and at its machine while held", () => {
    const p = part({ doneProcess1: 4, designState: null, addedProcesses: [proc("cnc", { qa: true })] });
    expect(placeOfPart(p)).toMatchObject({ machine: "laser", state: "qa" });
    expect(placeOfPart({ ...p, qaHeld: true })).toMatchObject({ machine: "laser", state: "made" });
    expect(placeOfPart(part({ doneProcess1: 4, designState: null, qaHeld: true }))).toMatchObject({ machine: "laser", state: "made", made: 4 });
  });
  it("leaves out what isn't on the shop floor", () => {
    expect(placeOfPart(part({ designState: "Not Started" }))).toBeNull();
    expect(placeOfPart(part({ designState: "Ready for QA" }))).toBeNull();
    expect(placeOfPart(part({ process1: "3d-bambu" }))).toBeNull();
    expect(placeOfPart(part({ classification: "cots" }))).toBeNull();
  });
});

describe("stuckFor", () => {
  it("counts the days of the part that waited longest, only while nobody started and only once it's long", () => {
    const now = new Date("2026-12-25T00:00:00Z").getTime();
    const job = (stageAt: string, over: Partial<CardPart> = {}) => jobsOf([part({ stageAt, ...over }), part({ stageAt: "2026-12-24T00:00:00Z" })], [], "Omer")[0];
    expect(stuckFor(job("2026-12-16T00:00:00Z"), now)).toBe(9);
    expect(stuckFor(job("2026-12-22T00:00:00Z"), now)).toBe(0);
    expect(stuckFor(job("2026-12-16T00:00:00Z", { doneProcess1: 1, designState: null }), now)).toBe(0);
  });
});

describe("jobsOf", () => {
  it("a batch holds only the parts still at its machine; the rest are a job at the next one", () => {
    const a = part({ ...inB(), doneProcess1: 1, designState: null });
    const b = part({ ...inB(), doneProcess1: 4, designState: null, addedProcesses: [proc("countersunk")] });
    const jobs = jobsOf([a, b], [batch({ madeBy: "Omer" })], "Omer");
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ key: "b1", machine: "laser", state: "doing", gone: 1, mine: true, made: 1, full: 4 });
    expect(jobs[1]).toMatchObject({ batch: null, machine: "countersunk", state: "todo", maker: null });
    expect(jobs[1].parts[0].part.id).toBe(b.id);
  });
  it("drops a batch its machine has finished with", () => {
    const b = part({ ...inB(), designState: "Ready for QA" });
    expect(jobsOf([b], [batch()], "Omer")).toEqual([]);
  });
  it("groups parts nobody has by machine and stock", () => {
    const jobs = jobsOf([part(), part(), part({ material: "5mm 6061-T6" })], [], "Omer");
    expect(jobs.map((j) => j.parts.length).sort()).toEqual([1, 2]);
  });
  it("puts mine first, then by priority, then what QA sent back", () => {
    const jobs = jobsOf(
      [part(inB("low")), part(inB("high")), part(inB("mine")), part({ ...inB("fix"), designState: "Reproduction" })],
      [batch({ id: "low", priority: "low" }), batch({ id: "high", priority: "critical" }), batch({ id: "mine", madeBy: "Omer" }), batch({ id: "fix" })],
      "Omer",
    );
    expect(jobs.map((j) => j.key)).toEqual(["mine", "high", "fix", "low"]);
  });
});

it("shows what is on its way to a machine", () => {
  const cutting = part({ doneProcess1: 1, designState: null, addedProcesses: [proc("cnc")] });
  const waiting = part({ doneProcess1: 4, designState: null, addedProcesses: [proc("cnc", { qa: true })] });
  expect(comingTo([cutting, waiting, part()], "cnc").map((c) => [c.from, c.qa])).toEqual([["laser", false], ["laser", true]]);
});

it("knows a part's next stop", () => {
  const p = part({ addedProcesses: [proc("cnc", { qa: true })] });
  expect(nextStop({ part: p, at: placeOfPart(p)! })).toEqual({ machine: "cnc", qa: true });
  const last = part();
  expect(nextStop({ part: last, at: placeOfPart(last)! })).toBeNull();
});

it("Post Processing is a place of its own", () => {
  const p = part({ ...inB(), designState: "Post Processing" });
  expect(inPost([p])).toHaveLength(1);
  expect(jobsOf([p], [batch()], "Omer")).toEqual([]);
});

it("offers Auto Layout for CNC plates only", () => {
  expect(toolsFor({ machine: "cnc", material: "3mm 6061-T6" })).toEqual(["gcode", "layout"]);
  expect(toolsFor({ machine: "cnc", material: "Aluminum 40x20mm 2mm wall Box tube" })).toEqual(["gcode"]);
  expect(toolsFor({ machine: "laser", material: "3mm 6061-T6" })).toEqual(["dxf"]);
  expect(toolsFor({ machine: "lathe", material: '1/2" Hex Shaft' })).toEqual([]);
});

it("finds released parts no machine can take yet", () => {
  expect(notSetUp([part({ process1: null }), part({ material: null }), part()])).toHaveLength(2);
});

it("puts away what was started, by system", () => {
  const list = putAway([part(), part({ doneProcess1: 1, designState: null, systemId: "s2", systemName: "Climber" }), part({ designState: "Post Processing" })]);
  expect(list.map((s) => [s.systemName, s.parts.length])).toEqual([["Climber", 1], ["Intake", 1]]);
});
