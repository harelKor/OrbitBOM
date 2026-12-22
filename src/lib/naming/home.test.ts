import { describe, expect, it } from "vitest";
import type { NamingDraft } from "./code";
import { closeness, homeSection, sectionOfCode } from "./home";
import type { NamingInput } from "./suggest";

// One copy per part, a 1 m box at x along the X axis.
const input = (ids: [string, number][], touches: [string, string, number][] = [], screws: [string, string, number][] = []): NamingInput => {
  const at = new Map(ids.map(([id], i) => [id, i]));
  return {
    copies: ids.map(([id, x]) => ({ part: id, name: `Part ${id}`, made: true, min: [x, 0, 0], max: [x + 1, 1, 1] })),
    touches: touches.map(([a, b, m2]) => [at.get(a)!, at.get(b)!, m2]),
    screws: screws.map(([a, b, n]) => [at.get(a)!, at.get(b)!, n]),
  };
};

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
    const g = closeness(
      input(
        [["p", 0], ["b", 1], ["c", 2], ["d", 3], ["x", 50]],
        [["p", "c", 0.001], ["p", "d", 0.001]],
        [["p", "b", 2]],
      ),
    );
    expect(homeSection("p", draft, g, nameOf, 3)).toBe("s:s1");
  });

  it("counts a part already named with this system's code", () => {
    const g = closeness(input([["p", 0], ["coded", 1], ["b", 30]], [["p", "coded", 0.01], ["p", "b", 0.0001]]));
    expect(homeSection("p", draft, g, nameOf, 3)).toBe("g:g2");
    // Another system's code counts for nothing.
    expect(homeSection("p", draft, g, nameOf, 4)).toBe("s:s1");
  });

  it("falls back on the nearest parts when nothing touches it", () => {
    const g = closeness(input([["p", 0], ["a", 1.5], ["l", 2.5], ["d", 90]]));
    expect(homeSection("p", draft, g, nameOf, 3)).toBe("g:g1");
  });

  it("leaves it to the highlighted section with no neighbour placed or no 3D", () => {
    const g = closeness(input([["p", 0], ["q", 1], ["r", 2]], [["p", "q", 0.01]]));
    expect(homeSection("p", draft, g, nameOf, 3)).toBeNull();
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
