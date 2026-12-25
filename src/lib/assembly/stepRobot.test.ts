import { describe, expect, it } from "vitest";
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import type { PartStock } from "./stock";
import { stepRobot } from "./stepRobot";

const tick = { by: "Noa", at: "2027-02-04T10:00:00Z" };
const step = (id: string, partKeys: string[], over: Partial<AssemblyStep> = {}): AssemblyStep => ({ id, systemId: "A", subCode: null, position: Number(id), kind: "step", subRef: null, systemRef: null, title: id, body: "", critical: false, partKeys, stepRefs: [], camera: null, imageKey: null, imageUrl: null, tick: null, ...over });
const part = (key: string, qty: number, st: Partial<PartStock> = {}): AssemblyPart => ({ key, id: key, systemId: "A", name: key, number: null, qty, sub: null, cots: false, thumbUrl: null, stock: { have: qty, inRobot: 0, inStock: true, made: 0, status: "In Stock", where: { kind: "production" }, due: null, item: null, place: null, sent: false, ...st } });
const data = (parts: AssemblyPart[], steps: AssemblyStep[]): AssemblyData => ({ systems: [{ id: "A", name: "Arm" }], parts, subs: [], steps });

describe("stepRobot", () => {
  it("counts a finished step's own copies in, and only those", () => {
    const d = data([part("plate", 2), part("bolt", 4)], [step("1", ["plate", "bolt#a"]), step("2", ["bolt#b", "bolt#c"])]);
    expect(stepRobot(d, "1", true)).toEqual({ add: [{ id: "plate", n: 2 }, { id: "bolt", n: 1 }], left: 0 });
  });

  it("never counts a copy twice, and catches up with steps ticked before", () => {
    const steps = [step("1", ["bolt#a", "bolt#b"], { tick }), step("2", ["bolt#c"])];
    expect(stepRobot(data([part("bolt", 4, { inRobot: 2 })], steps), "2", true).add).toEqual([{ id: "bolt", n: 1 }]);
    expect(stepRobot(data([part("bolt", 4, { inRobot: 4 })], steps), "2", true)).toEqual({ add: [], left: 0 });
    expect(stepRobot(data([part("bolt", 4)], steps), "2", true).add).toEqual([{ id: "bolt", n: 3 }]);
  });

  it("leaves out what isn't in stock and says so", () => {
    const d = data([part("plate", 2, { have: 0, inStock: false }), part("nut", 4, { have: 3 })], [step("1", ["plate", "nut"])]);
    expect(stepRobot(d, "1", true)).toEqual({ add: [{ id: "nut", n: 3 }], left: 2 });
  });

  it("takes them out when unticked, unless more were counted by hand", () => {
    const steps = [step("1", ["bolt#a", "bolt#b"], { tick }), step("2", ["bolt#c"], { tick })];
    expect(stepRobot(data([part("bolt", 4, { inRobot: 3 })], steps), "1", false).add).toEqual([{ id: "bolt", n: -2 }]);
    expect(stepRobot(data([part("bolt", 4, { inRobot: 4 })], steps), "1", false).add).toEqual([]);
    expect(stepRobot(data([part("bolt", 4, { inRobot: 1 })], steps), "1", false).add).toEqual([]);
  });
});
