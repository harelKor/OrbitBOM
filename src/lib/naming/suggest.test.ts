import { describe, expect, it } from "vitest";
import type { NamingDraft } from "./code";
import system400 from "./fixtures/system-400.json";
import { buildGraph, mirrorTwins, order, suggestDraft, type NamingInput } from "./suggest";

type Copy = NamingInput["copies"][number];
// A made part's copy: a box `w` m wide at x, on the floor.
const box = (part: string, x: number, w = 0.05, extra: Partial<Copy> = {}): Copy => ({ part, name: "", made: true, min: [x, 0, 0], max: [x + w, 0.05, 0.01], ...extra });
const groupsOf = (d: NamingDraft) => d.groups.map((g) => [...g.parts, ...g.subs.flatMap((s) => s.parts)].sort());
const all = (d: NamingDraft) => [...d.loose, ...groupsOf(d).flat()];

describe("Suggest (naming)", () => {
  it("keeps parts that share faces together, apart from what they only graze", () => {
    // a–b–c bolted face to face, d–e–f the same, c and d only meeting along an edge.
    // Different sizes: equal boxes evenly spaced would read as left and right twins.
    const copies = ["a", "b", "c", "d", "e", "f"].map((p, i) => box(p, i * 0.06, 0.03 + i * 0.004));
    const touches: NamingInput["touches"] = [
      [0, 1, 5e-4],
      [1, 2, 5e-4],
      [3, 4, 5e-4],
      [4, 5, 5e-4],
      [2, 3, 0],
    ];
    const d = suggestDraft({ copies, touches, screws: [[0, 1, 2]] });
    expect(groupsOf(d).sort()).toEqual([
      ["a", "b", "c"],
      ["d", "e", "f"],
    ]);
  });

  it("finds left and right copies and numbers them one after the other", () => {
    const copies = [box("plateL", -0.2, 0.01), box("plateR", 0.19, 0.01), box("spacer", -0.1, 0.2)];
    const twins = mirrorTwins({ copies, touches: [], screws: [] });
    expect(twins.get("plateL")).toBe("plateR");
    expect(twins.has("spacer")).toBe(false);
  });

  it("orders a group from its biggest part outward", () => {
    const input: NamingInput = {
      copies: [box("bracket", 0.1, 0.02), box("plate", 0, 0.3), box("spacer", 0.2, 0.01)],
      touches: [
        [1, 0, 4e-4],
        [0, 2, 1e-4],
      ],
      screws: [],
    };
    const g = buildGraph(input);
    const size = (id: string) => ({ plate: 3, bracket: 2, spacer: 1 })[id] ?? 0;
    expect(order(["bracket", "spacer", "plate"], g, size)).toEqual(["plate", "bracket", "spacer"]);
  });

  it("ties made parts through the bought part between them", () => {
    // Two plates that don't touch, both on one bearing.
    const input: NamingInput = {
      copies: [box("plateA", 0, 0.05), box("plateB", 0.2, 0.05), { ...box("bearing", 0.1, 0.05), made: false, name: "Bearing" }],
      touches: [
        [0, 2, 3e-4],
        [1, 2, 2e-4],
      ],
      screws: [],
    };
    expect(buildGraph(input).get("plateA")?.get("plateB")).toBeGreaterThan(0);
  });

  it("numbers every made part once and never a bought one", () => {
    const input = system400 as unknown as NamingInput;
    const d = suggestDraft(input);
    const made = new Set(input.copies.filter((c) => c.made).map((c) => c.part));
    const placed = all(d);
    expect(placed.length).toBe(made.size);
    expect(new Set(placed)).toEqual(made);
    expect(d.groups.length).toBeLessThanOrEqual(9);
    // As the team numbers: every part in a sub-group (411-01, never 410-01).
    expect(d.groups.every((g) => g.parts.length === 0 && g.subs.length > 0)).toBe(true);
  });

  // The real check: system 400, numbered by the team, read from its STEP (fixtures/system-400.json).
  // The old Suggest scored 0.00 here (a random split); this one 0.78 / 84% by group and 0.75 / 83% by
  // sub-group (2026-12-21). Raise these when Suggest improves.
  it("groups system 400 the way the team did", () => {
    const input = system400 as unknown as NamingInput;
    const truth = system400.truth as Record<string, string>;
    const d = suggestDraft(input);
    const group = new Map<string, string>();
    const sub = new Map<string, string>();
    for (const g of d.groups)
      for (const s of g.subs)
        for (const p of s.parts) {
          group.set(p, g.id);
          sub.set(p, s.id);
        }
    const byGroup = score(group, (p) => truth[p]?.slice(0, 2));
    const bySub = score(sub, (p) => truth[p]);
    expect(byGroup.ari).toBeGreaterThanOrEqual(0.75);
    expect(byGroup.placed).toBeGreaterThanOrEqual(0.82);
    expect(bySub.ari).toBeGreaterThanOrEqual(0.7);
    expect(bySub.placed).toBeGreaterThanOrEqual(0.8);
  });
});

// How well found groups match the team's: the adjusted Rand index (1 = the same split, 0 = no
// better than chance) and the share of parts in the found group that best stands for their own
// (each found group standing for one of the team's at most).
function score(found: Map<string, string>, truth: (p: string) => string | undefined) {
  const parts = [...found.keys()].filter((p) => truth(p));
  const pairs = (n: number) => (n * (n - 1)) / 2;
  const count = (key: (p: string) => string) => {
    const m = new Map<string, number>();
    for (const p of parts) m.set(key(p), (m.get(key(p)) ?? 0) + 1);
    return m;
  };
  const both = count((p) => `${found.get(p)}|${truth(p)}`);
  const sum = (m: Map<string, number>) => [...m.values()].reduce((s, n) => s + pairs(n), 0);
  const [ij, a, b] = [sum(both), sum(count((p) => found.get(p)!)), sum(count((p) => truth(p)!))];
  const expected = (a * b) / pairs(parts.length);
  const used = new Set<string>();
  const usedTruth = new Set<string>();
  let right = 0;
  for (const [k, n] of [...both].sort((x, y) => y[1] - x[1])) {
    const [f, t] = k.split("|");
    if (used.has(f) || usedTruth.has(t)) continue;
    used.add(f);
    usedTruth.add(t);
    right += n;
  }
  return { ari: (ij - expected) / ((a + b) / 2 - expected), placed: right / parts.length };
}
