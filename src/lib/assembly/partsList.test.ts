import { describe, expect, it } from "vitest";
import type { AssemblyStep } from "@/lib/data/assembly";
import { oneNeed, partRows, passes, sectionsOf, stageOf } from "./partsList";
import type { Need, Readiness } from "./ready";
import type { Book } from "./view";

const A = "sys";
const step = (id: string, subCode: string | null) => ({ id, systemId: A, subCode, kind: "step" }) as unknown as AssemblyStep;
const need = (id: string, over: Partial<Need> = {}): Need => ({ part: { id }, copies: 2, here: 2, inRobot: 0, short: 0, where: { kind: "shelf" }, due: null, kept: null, ...over }) as Need;
const s1 = step("one", "n1");
const s2 = step("two", null);
const book = { steps: (p: { sub: string | null }) => (p.sub ? [s1] : [s2]) } as unknown as Book;
const unit = (st: AssemblyStep | null, sub: string | null, needs: Need[]): Readiness["units"][number] => ({ step: st, place: { systemId: A, sub }, ticked: false, items: [], needs, gone: 0 });
const qa = need("x", { here: 0, short: 2, where: { kind: "qa" } });
const units = [unit(s1, "n1", [need("x"), qa]), unit(null, null, [need("loose")]), unit(s2, null, [need("x", { copies: 1, here: 1 })])];

describe("the Parts list", () => {
  it("says how far a part is", () => {
    expect([need("a", { inRobot: 2 }), need("a"), qa, need("a", { short: 1, where: { kind: "route" } }), need("a", { short: 1, where: { kind: "unordered" } })].map(stageOf)).toEqual([4, 3, 2, 1, 0]);
    expect([passes(qa, "missing"), passes(need("a"), "missing"), passes(need("a"), "all")]).toEqual([true, false, true]);
    expect(oneNeed([])).toBeNull();
    expect(oneNeed([need("a"), qa])).toMatchObject({ copies: need("a").copies + qa.copies, short: qa.short, where: qa.where });
  });
  it("puts each part under its step, missing ones first, and what no step holds last", () => {
    const [sub, own] = sectionsOf(book, { units }, { systemId: A, sub: null });
    expect(sub.steps[0].rows[0]).toBe(qa);
    expect(own.steps.map((x) => x.step?.id ?? null)).toEqual(["two", null]);
    expect(sectionsOf(book, { units }, { systemId: "other", sub: null })).toEqual([]);
  });
  it("adds a part's copies up over the steps that take it", () => {
    const x = partRows(sectionsOf(book, { units }, { systemId: A, sub: null })).find((r) => r.need.part.id === "x")!;
    expect([x.need.copies, x.need.short, x.need.where.kind, x.at.length]).toEqual([5, 2, "qa", 3]);
  });
});
