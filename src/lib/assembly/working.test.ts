import { describe, expect, it } from "vitest";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import type { NowStep } from "./ready";
import { makeBook } from "./view";
import { firstName, nextRows, shownWorker, workerOf, WORKING_MS, workingSince, type Worker } from "./working";

const A = "0b5c2a4e-1111-4222-8333-944455556666";
const noa: Worker = { id: "noa", by: "Noa", since: "" };
const ido: Worker = { id: "ido", by: "Ido", since: "" };
const step = (id: string, over: Partial<AssemblyStep> = {}): AssemblyStep => ({ id, systemId: A, subCode: null, position: 0, kind: "step", subRef: null, systemRef: null, title: id, body: "", critical: false, partKeys: [], stepRefs: [], camera: null, imageKey: null, imageUrl: null, tick: null, ...over });
const bookOf = (steps: AssemblyStep[]) => makeBook({ systems: [{ id: A, name: "Arm" }], parts: [], subs: [{ systemId: A, code: "n1", name: "Gearbox" }], steps } as AssemblyData);

it("ends by itself after three hours", () => {
  expect(workingSince(WORKING_MS + 5).getTime()).toBe(5);
  expect([firstName(" Noa  Levi"), firstName("Ido"), firstName(null)]).toEqual(["Noa", "Ido", "Someone"]);
});

describe("whose step it is", () => {
  it("follows whoever is on a sub-assembly into its steps, and out of them", () => {
    const sub = step("sub", { kind: "sub", subRef: "n1" });
    const inner = [step("in1", { subCode: "n1" }), step("in2", { subCode: "n1", working: ido })];
    expect(workerOf(bookOf([sub, ...inner]), sub)).toBe(ido);
    const whole = { ...sub, working: noa };
    const book = bookOf([whole, ...inner]);
    expect(workerOf(book, inner[0])).toBe(noa);
    expect(workerOf(book, inner[1])).toBe(ido);
  });
  it("is nobody's once it's done", () => {
    const s = step("1", { working: noa, tick: { by: "Noa", at: "2027-02-04T10:00:00Z" } });
    expect(workerOf(bookOf([s]), s)).toBeNull();
  });
  it("shows this phone's press at once, moving the member off the step before", () => {
    const [was, now, other] = [step("a", { working: noa }), step("b", { working: ido }), step("c", { working: ido })];
    const own = { on: "b", me: noa, until: null };
    expect([was, now, other].map((s) => shownWorker(own, {}, s)?.id ?? null)).toEqual([null, "noa", "ido"]);
    const page = {};
    expect(shownWorker({ ...own, until: page }, page, now)).toBe(noa);
    expect(shownWorker({ ...own, until: {} }, page, now)).toBe(ido); // the page is newer
    expect(shownWorker({ ...own, on: null }, page, was)).toBeNull(); // left it
  });
});

it("next steps send you to what nobody is on", () => {
  const place = { systemId: A, sub: null };
  const at = (id: string, over: Partial<NowStep> = {}): NowStep => ({ place, step: step(id), n: 1, ...over });
  const on = new Map([["1", ido], ["4", noa]]);
  const rows = nextRows([at("1"), at("2"), at("3"), at("4"), at("5", { place: { systemId: A, sub: "n1" } }), at("6", { more: 2 })], (s) => on.get(s.id) ?? null, "noa");
  expect(rows.map((r) => [r.step.id, r.next, r.worker?.by])).toEqual([
    ["4", 0, "Noa"],
    ["2", 1, undefined],
    ["5", 0, undefined],
    ["6", 0, undefined],
    ["1", 0, "Ido"],
  ]);
});
