import { describe, expect, it } from "vitest";
import type { ViewerModel } from "@/components/viewer/types";
import { checkedSteps, countGuide, itemMapper, mapGuide, matchParts, placedCopies, type GuidePart, type PlacedCopy, type SourceStep } from "./copyGuide";
import { cleanGuide, emptyGuide, newShot } from "./guide";

const part = (key: string, over: Partial<GuidePart> = {}): GuidePart => ({ key, name: key, code: null, shape: null, cots: false, ...over });

describe("which part is which", () => {
  it("goes by the key, and says when the shape is another", () => {
    const m = matchParts([part("a", { shape: "1" }), part("b", { shape: "2" }), part("bolt", { shape: "3", cots: true })], [part("a", { shape: "1" }), part("b", { shape: "9" }), part("bolt", { shape: "4", cots: true })]);
    expect([...m]).toEqual([
      ["a", { to: "a", changed: false }],
      ["b", { to: "b", changed: true }],
      ["bolt", { to: "bolt", changed: false }],
    ]);
  });

  it("then by the number without its letter, the shape, and a bought part's name", () => {
    const m = matchParts(
      [part("p1", { code: "1690-27-421-01", shape: "1" }), part("p2", { shape: "2" }), part("p3", { name: "NEO", cots: true }), part("p4", { name: "Part 1" }), part("p5")],
      [part("q1", { code: "1690-27-421-01", shape: "8" }), part("q2", { shape: "2" }), part("q3", { name: " neo", cots: true }), part("q4", { name: "Part 1" })],
    );
    expect(m.get("p1")).toEqual({ to: "q1", changed: true });
    expect(m.get("p2")).toEqual({ to: "q2", changed: false });
    expect(m.get("p3")?.to).toBe("q3");
    expect(m.get("p4")?.to).toBeNull(); // a made part's name alone says nothing
    expect(m.get("p5")?.to).toBeNull();
  });

  it("never guesses between two, and gives each part once", () => {
    const twins = [part("q1", { shape: "s" }), part("q2", { shape: "s" })];
    expect(matchParts([part("p1", { shape: "s" })], twins).get("p1")?.to).toBeNull();
    const m = matchParts([part("q1", { shape: "s" }), part("p2", { shape: "s" })], twins);
    expect([m.get("q1")?.to, m.get("p2")?.to]).toEqual(["q1", "q2"]);
  });
});

describe("which copy is which", () => {
  const at = (o: string, x: number): PlacedCopy => ({ o, at: [x, 0, 0] });
  const match = matchParts([part("a"), part("b", { code: "7" }), part("gone")], [part("a"), part("b2", { code: "7" })]);

  it("keeps the same copy, else the one that sits in the same spot, once", () => {
    const item = itemMapper(match, new Map([["b", [at("n1", 0), at("n2", 1), at("n3", 1.001), at("n4", 5)]]]), new Map([["b2", [at("n1", 0), at("x", 1.002)]]]));
    expect(item("b")).toEqual({ item: "b2", lost: false });
    expect(item("b#n1")).toEqual({ item: "b2#n1", lost: false });
    expect(item("b#n2")).toEqual({ item: "b2#x", lost: false });
    expect(item("b#n2")).toEqual({ item: "b2#x", lost: false }); // the same answer again
    expect(item("b#n3")).toEqual({ item: "b2#n3", lost: true }); // that spot is taken
    expect(item("b#n4")).toEqual({ item: "b2#n4", lost: true });
  });
  it("leaves a part that isn't there as it was, and asks nothing of a robot with no 3D", () => {
    const item = itemMapper(match, null, null);
    expect(item("gone#n1")).toEqual({ item: "gone#n1", lost: true });
    expect(item("a#n9")).toEqual({ item: "a#n9", lost: false });
  });

  it("reads the copies of the systems asked for", () => {
    const t = (x: number) => [1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const model = { groups: [{ systemIds: ["S"] }, { systemIds: ["T"] }], placements: [{ k: "a", t: t(2), g: 0, o: "1" }, { k: "a", t: t(3), g: 1, o: "2" }, { k: "b", t: t(0), g: 0 }] } as unknown as ViewerModel;
    expect([...placedCopies(model, new Set(["S"]))!]).toEqual([["a", [{ o: "1", at: [2, 0, 0] }]]]);
    expect(placedCopies(model, null)!.get("a")).toHaveLength(2);
    expect(placedCopies(null, null)).toBeNull();
  });
});

let n = 0;
const step = (id: string, over: Partial<SourceStep> = {}): SourceStep => ({ id, systemId: "S", subCode: null, position: n++, kind: "step", subRef: null, systemRef: null, title: id, body: "", critical: false, partKeys: [], stepRefs: [], needs: null, job: null, camera: null, guide: null, draft: false, ...over });
const camera = { target: [0, 0, 0], dir: [1, 1, 1], half: 0.2, projection: "ortho" } as const;

const copy = (steps: SourceStep[], over: { subs?: { systemId: string; code: string; name: string; position: number }[]; subParts?: { systemId: string; partKey: string; code: string }[]; to?: GuidePart[]; taken?: string[] } = {}) => {
  const from = ["a", "b", "c"].map((k) => part(k, { name: `Part ${k}`, shape: k }));
  const match = matchParts(from, over.to ?? from);
  let id = 0;
  return mapGuide(
    { steps, subs: over.subs ?? [], subParts: over.subParts ?? [] },
    { systems: new Map([["S", "T"]]), match, item: itemMapper(match, null, null), names: new Map(from.map((p) => [p.key, p.name])), taken: over.taken ?? [], robot: "Robot B", newId: () => `new-${++id}` },
  );
};

describe("the guide on the other robot", () => {
  it("is the same steps as drafts, pointing at each other", () => {
    const g = copy([step("1", { partKeys: ["a", "b#n1"], body: "Note" }), step("2", { partKeys: ["c"], stepRefs: ["1", "elsewhere"] })]);
    expect(g.steps).toMatchObject([
      { id: "new-1", systemId: "T", position: 0, partKeys: ["a", "b#n1"], body: "Note", draft: true, guide: null },
      { id: "new-2", position: 1, stepRefs: ["new-1"] },
    ]);
    expect(g).toMatchObject({ look: 0, found: true });
  });

  it("brings the pictures' words, moves and tools, never the other robot's stills", () => {
    const shot = { ...newShot({ ...camera, target: [0, 0, 0], dir: [1, 1, 1] }), text: { en: "Slide it in", he: "" }, moves: [{ items: ["a"], path: [[0, 0, 10]] as [number, number, number][], start: 0, end: 1, at: [] }], clear: ["b"], imageKey: "assembly/old.webp", look: 3, sig: "x" };
    const g = copy([step("1", { partKeys: ["a"], guide: { ...emptyGuide(), tools: ["4 mm hex key"], check: { en: "Flat", he: "" }, shots: [shot] } })], {
      to: [part("a2", { shape: "a" }), part("b", { shape: "b" })],
    }).steps[0].guide!;
    expect(g).toMatchObject({ tools: ["4 mm hex key"], check: { en: "Flat" } });
    expect(g.shots[0]).toMatchObject({ text: { en: "Slide it in" }, clear: ["b"], imageKey: null });
    expect(g.shots[0].moves[0].items).toEqual(["a2"]);
    expect(g.shots[0].look).toBeUndefined();
    expect(g.copied).toBeUndefined();
  });

  it("says which steps to look at, till they are saved", () => {
    const g = copy([step("1", { partKeys: ["a"] }), step("2", { partKeys: ["b", "c#n1"] })], { to: [part("a", { shape: "a" }), part("b", { shape: "other" })] });
    expect(g.look).toBe(1);
    expect(g.steps[1]).toMatchObject({ partKeys: ["b", "c#n1"], guide: { copied: { robot: "Robot B", parts: ["Part b", "Part c"] } } });
    expect(cleanGuide(g.steps[1].guide)?.copied).toBeUndefined();
  });

  it("brings the sub-assemblies with their parts, under a free code", () => {
    const steps = [step("sub", { kind: "sub", subRef: "n1" }), step("in", { subCode: "n1", partKeys: ["a"] })];
    const subs = [{ systemId: "S", code: "n1", name: "Gearbox", position: 0 }, { systemId: "S", code: "n2", name: "No step opens it", position: 1 }];
    const subParts = [{ systemId: "S", partKey: "a", code: "n1" }, { systemId: "S", partKey: "c", code: "n1" }, { systemId: "S", partKey: "b", code: "n2" }];
    const same = copy(steps, { subs, subParts });
    expect(same.subs).toEqual([{ systemId: "T", code: "n1", name: "Gearbox", position: 0 }]);
    expect(same.subParts).toEqual([{ systemId: "T", partKey: "a", code: "n1" }, { systemId: "T", partKey: "c", code: "n1" }]);
    const other = copy(steps, { subs, subParts, taken: ["n1"], to: [part("a", { shape: "a" })] });
    const code = other.subs[0].code;
    expect(["n1", "n2"]).not.toContain(code);
    expect(other.steps).toMatchObject([{ kind: "sub", subRef: code, guide: { copied: { parts: ["Part c"] } } }, { subCode: code, position: 0 }]);
    expect(other.subParts).toEqual([{ systemId: "T", partKey: "a", code }]);
  });

  it("leaves out drafts, what sits in a draft sub-assembly, and systems with no pair", () => {
    const steps = [step("1"), step("2", { draft: true }), step("sub", { kind: "sub", subRef: "n1", draft: true }), step("in", { subCode: "n1" }), step("sys", { systemId: null, kind: "system", systemRef: "X" })];
    expect(checkedSteps(steps).map((s) => s.title)).toEqual(["1", "sys"]);
    expect(copy(steps).steps.map((s) => s.title)).toEqual(["1"]);
    expect(countGuide([step("a"), step("b", { kind: "sub" }), step("c")])).toEqual({ steps: 2, subs: 1 });
  });
});
