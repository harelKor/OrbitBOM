import { describe, expect, it } from "vitest";
import type { NamingDraft } from "./code";
import { homeSection, sectionOfCode } from "./home";
import { buildGraph, type Link, type SuggestPart } from "./suggest";

const part = (id: string, x: number, name = `Part ${id}`): SuggestPart => ({ id, name, size: 1, pos: [x, 0, 0] });

describe("where a picked part goes", () => {
  const draft: NamingDraft = {
    loose: ["l"],
    groups: [
      { id: "g1", parts: ["a"], subs: [{ id: "s1", parts: ["b", "c"] }] },
      { id: "g2", parts: ["d"], subs: [] },
    ],
  };
  const names: Record<string, string> = { coded: "1690-27-320-04A" };
  const nameOf = (id: string) => names[id] ?? null;

  it("goes to the sub-group its bolted and touching neighbours are in", () => {
    const parts = [part("p", 0), part("b", 1), part("c", 2), part("d", 3), part("x", 50)];
    const links: Link[] = [
      { a: "p", b: "b", kind: "screw", n: 2 },
      { a: "p", b: "c", kind: "touch" },
      { a: "p", b: "d", kind: "touch" },
    ];
    expect(homeSection("p", draft, buildGraph(parts, links), nameOf, 3)).toBe("s:s1");
  });

  it("counts a part already named with this system's code", () => {
    const parts = [part("p", 0), part("coded", 1), part("b", 30)];
    const links: Link[] = [
      { a: "p", b: "coded", kind: "rigid" },
      { a: "p", b: "b", kind: "touch" },
    ];
    expect(homeSection("p", draft, buildGraph(parts, links), nameOf, 3)).toBe("g:g2");
    // Another system's code counts for nothing.
    expect(homeSection("p", draft, buildGraph(parts, links), nameOf, 4)).toBe("s:s1");
  });

  it("falls back on the nearest parts when nothing touches it", () => {
    const parts = [part("p", 0), part("a", 1), part("l", 2), part("d", 90)];
    expect(homeSection("p", draft, buildGraph(parts, []), nameOf, 3)).toBe("g:g1");
  });

  it("leaves it to the highlighted section with no neighbour placed or no 3D", () => {
    const parts = [part("p", 0), part("q", 1), part("r", 2)];
    expect(homeSection("p", draft, buildGraph(parts, [{ a: "p", b: "q", kind: "rigid" }]), nameOf, 3)).toBeNull();
    expect(homeSection("p", draft, null, nameOf, 3)).toBeNull();
  });

  it("maps a code to the panel's section", () => {
    expect(["1690-27-300-01A", "1690-27-310-01A", "1690-27-311-01A", "1690-27-312-01A", "1690-27-330-01A", "1690-27-410-01A", "Bolt"].map((n) => sectionOfCode(draft, n, 3))).toEqual([
      "loose",
      "g:g1",
      "s:s1",
      null,
      null,
      null,
      null,
    ]);
  });
});
