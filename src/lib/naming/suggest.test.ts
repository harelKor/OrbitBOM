import { describe, expect, it } from "vitest";
import { cluster, buildGraph, order, suggestDraft, type Link, type SuggestPart } from "./suggest";

const part = (id: string, x: number, size = 1, extra: Partial<SuggestPart> = {}): SuggestPart => ({ id, name: `Part ${id}`, size, pos: [x, 0, 0], ...extra });

describe("Suggest (naming)", () => {
  it("keeps parts that bolt together in one group", () => {
    // Two clumps far apart: a–b–c screwed together, d–e–f touching.
    const parts = [part("a", 0, 5), part("b", 0.01), part("c", 0.02), part("d", 1, 3), part("e", 1.01), part("f", 1.02)];
    const links: Link[] = [
      { a: "a", b: "b", kind: "screw", n: 2 },
      { a: "b", b: "c", kind: "screw" },
      { a: "d", b: "e", kind: "touch" },
      { a: "e", b: "f", kind: "touch" },
      { a: "c", b: "d", kind: "touch" },
    ];
    const groups = cluster(parts.map((p) => p.id), buildGraph(parts, links), 2).map((g) => [...g].sort());
    expect(groups).toEqual([["a", "b", "c"], ["d", "e", "f"]]);
  });

  it("orders a group from its biggest part outward", () => {
    const parts = [part("bracket", 0.1), part("plate", 0, 9), part("spacer", 0.2)];
    const g = buildGraph(parts, [
      { a: "plate", b: "bracket", kind: "screw" },
      { a: "bracket", b: "spacer", kind: "touch" },
    ]);
    expect(order(["bracket", "spacer", "plate"], g, (id) => parts.find((p) => p.id === id)!.size)).toEqual(["plate", "bracket", "spacer"]);
  });

  it("makes groups with sub-groups for a bigger system, every part once", () => {
    const parts: SuggestPart[] = [];
    const links: Link[] = [];
    // 4 assemblies of 3 clumps of 4 parts each.
    for (let a = 0; a < 4; a++) {
      for (let c = 0; c < 3; c++) {
        for (let i = 0; i < 4; i++) {
          const id = `${a}${c}${i}`;
          parts.push(part(id, a * 10 + c + i * 0.01, i === 0 ? 5 : 1, { body: `${a}${c}` }));
          if (i) links.push({ a: `${a}${c}0`, b: id, kind: "rigid" });
        }
        if (c) links.push({ a: `${a}${c - 1}0`, b: `${a}${c}0`, kind: "touch" });
      }
    }
    const draft = suggestDraft(parts, links);
    expect(draft.groups).toHaveLength(4);
    const all = draft.groups.flatMap((g) => [...g.parts, ...g.subs.flatMap((s) => s.parts)]);
    expect(new Set(all).size).toBe(parts.length);
    for (const g of draft.groups) {
      expect(new Set(g.subs.flatMap((s) => s.parts).map((id) => id[0])).size).toBe(1);
      for (const s of g.subs) expect(new Set(s.parts.map((id) => id.slice(0, 2))).size).toBe(1);
    }
    expect(draft.groups[0].name).toMatch(/^Part/);
  });

  it("puts a small system's parts straight in the system", () => {
    const draft = suggestDraft([part("a", 0, 2), part("b", 1)], []);
    expect(draft).toEqual({ loose: ["a", "b"], groups: [] });
  });
});
