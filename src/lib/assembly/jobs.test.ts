import { describe, expect, it } from "vitest";
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import { hasJobs, jobsOf, jobState, lanesOf, nextJob } from "./jobs";
import { makeReadiness } from "./ready";
import type { PartStock } from "./stock";
import { makeBook } from "./view";

const A = "0b5c2a4e-1111-4222-8333-944455556666";
const step = (id: string, over: Partial<AssemblyStep> = {}): AssemblyStep => ({ id, systemId: A, subCode: null, position: 0, kind: "step", subRef: null, systemRef: null, title: id, body: "", critical: false, partKeys: [`p-${id}`], stepRefs: [], camera: null, imageKey: null, imageUrl: null, tick: null, ...over });
const sub = (id: string, code: string, over: Partial<AssemblyStep> = {}) => step(id, { kind: "sub", subRef: code, partKeys: [], ...over });
const job = (en: string) => ({ en, he: "" });
const tick = { by: "Noa", at: "2027-02-04T10:00:00Z" };
const stock = (have: number): PartStock => ({ have, inStock: true, inRobot: 0, made: 0, status: "In Stock", where: { kind: "qa" }, due: null, item: null, place: null, sent: false });

// Two sides are built, then the frame on both; the wheel and the hood go on the frame, the lid on the hood.
const STEPS = [
  sub("left", "n1", { job: job("Frame") }),
  sub("right", "n2", { job: job("Frame") }),
  step("tubes", { job: job("Frame"), needs: ["left"] }),
  step("square", { job: job("Frame"), needs: ["right", "tubes"] }),
  step("wheel", { job: job("Wheel"), needs: ["square"] }),
  step("shaft", { job: job("Wheel"), needs: ["wheel"] }),
  step("hood", { job: job("Hood"), needs: ["square"] }),
  step("lid", { job: job("Hood"), needs: ["hood", "tubes"] }),
  step("robot", { job: job("Onto the robot"), needs: ["shaft", "lid"] }),
  step("l1", { subCode: "n1" }),
  step("l2", { subCode: "n1" }),
  step("r1", { subCode: "n2" }),
];
function page(done: string[] = [], missing: string[] = [], steps = STEPS) {
  const list = steps.map((s, position) => ({ ...s, position, tick: done.includes(s.id) ? tick : null }));
  const parts = list.flatMap((s) => s.partKeys.map((key): AssemblyPart => ({ key, id: key, systemId: A, name: key, number: null, qty: 1, sub: s.subCode, cots: false, thumbUrl: null, stock: stock(missing.includes(s.id) ? 0 : 1) })));
  const data: AssemblyData = { systems: [{ id: A, name: "Arm" }], parts, subs: [{ systemId: A, code: "n1", name: "Left side" }, { systemId: A, code: "n2", name: "Right side" }], steps: list };
  const book = makeBook(data);
  const ready = makeReadiness(book, data);
  const jobs = jobsOf(book, A);
  const name = (key: string) => jobs.find((j) => j.key === key)!.job ?? key.split(":")[1];
  return { book, ready, jobs, name, state: (n: string) => jobState(book, ready, jobs, jobs.find((j) => name(j.key) === n)!) };
}

describe("the jobs of a system", () => {
  it("are its sub-assemblies and the steps of one name, in an order they can be built in", () => {
    const { book, jobs, name } = page();
    expect(hasJobs(book, A)).toBe(true);
    expect(jobs.map((j) => [name(j.key), j.steps.length])).toEqual([["n1", 2], ["n2", 1], ["Frame", 4], ["Wheel", 2], ["Hood", 2], ["Onto the robot", 1]]);
  });
  it("wait only for the jobs right before them", () => {
    const { jobs, name } = page();
    expect(Object.fromEntries(jobs.map((j) => [name(j.key), j.needs.map(name)]))).toEqual({ n1: [], n2: [], Frame: ["n1", "n2"], Wheel: ["Frame"], Hood: ["Frame"], "Onto the robot": ["Wheel", "Hood"] });
  });
  it("go in the steps' order when nobody said what they need", () => {
    const { jobs, name } = page([], [], STEPS.map((s) => ({ ...s, needs: null })));
    expect(jobs.find((j) => j.job === "Hood")!.needs.map(name)).toEqual(["Wheel"]);
  });
  it("come out even when two wait for each other", () => {
    const { jobs } = page([], [], [step("a", { job: job("One"), needs: [] }), step("b", { job: job("Two"), needs: ["a"] }), step("c", { job: job("One"), needs: ["b"] })]);
    expect(jobs.flatMap((j) => j.job ?? [])).toEqual(["One", "Two"]);
  });
});

describe("how a job stands", () => {
  it("says which can start and what the others come after", () => {
    const { state } = page();
    expect([state("n1").kind, state("n2").kind]).toEqual(["go", "go"]);
    expect(state("Frame")).toMatchObject({ kind: "after", done: 0, total: 4 });
    expect(state("Frame").after.map((j) => j.place.sub)).toEqual(["n1", "n2"]);
    expect(state("Hood").after.map((j) => j.job)).toEqual(["Frame"]);
  });
  it("opens two at once when the frame is done", () => {
    const { state, jobs, book, ready } = page(["l1", "l2", "r1", "tubes", "square"]);
    expect([state("n1").kind, state("Frame").kind, state("Wheel").kind, state("Hood").kind, state("Onto the robot").kind]).toEqual(["done", "done", "go", "go", "after"]);
    expect(nextJob(book, ready, jobs, jobs[2].key)?.job).toBe("Wheel");
  });
  it("says parts are missing only when nothing else comes first", () => {
    const early = page([], ["wheel", "r1"]);
    expect(early.state("Wheel")).toMatchObject({ kind: "after", short: 0 });
    expect(early.state("n2")).toMatchObject({ kind: "missing", short: 1 });
    expect(page(["l1", "l2", "r1", "tubes", "square"], ["wheel"]).state("Wheel")).toMatchObject({ kind: "missing", short: 1 });
  });
});

describe("the lines", () => {
  const draw = (needs: Record<string, string[]>) => lanesOf(Object.entries(needs).map(([key, n]) => ({ key, needs: n })));
  // Nothing runs over a dot, and only lines of one job share a lane.
  const clear = (needs: Record<string, string[]>) => {
    const { lane, lines } = draw(needs);
    const seen = new Map<string, number>();
    lane.forEach((l, r) => seen.set(`${r}:${l}`, -1));
    lines.forEach((x) => {
      for (let r = x.from + 1; r < x.to; r++) {
        expect([undefined, x.from]).toContain(seen.get(`${r}:${x.lane}`));
        seen.set(`${r}:${x.lane}`, x.from);
      }
    });
  };
  it("keep one line straight and the others beside it", () => {
    expect(draw({ a: [], b: ["a"], c: ["b"] })).toEqual({ lane: [0, 0, 0], lines: [{ from: 0, to: 1, lane: 0 }, { from: 1, to: 2, lane: 0 }], width: 1 });
    expect(draw({ left: [], right: [], frame: ["left", "right"] }).lane).toEqual([0, 1, 0]);
    expect(draw({ frame: [], wheel: ["frame"], hood: ["frame"], robot: ["wheel", "hood"] }).lane).toEqual([0, 0, 1, 0]);
  });
  it("leave one trunk, so many that wait for the same job stay narrow", () => {
    expect(draw({ a: [], b: ["a"], c: ["b"], d: ["a"], e: ["a"], f: ["a"], g: ["a"], h: ["a"] }).width).toBe(3);
  });
  it("never cross a job that isn't theirs", () => {
    clear({ a: [], b: [], c: ["a", "b"], d: ["c"], e: [], f: ["c", "e"], g: ["d"], h: ["c"], i: ["f", "g"], j: ["h", "i", "e"] });
    clear({ a: [], b: ["a"], c: ["a"], d: ["a"], e: ["a"], f: ["b", "c", "d", "e"], g: ["a", "f"] });
  });
});
