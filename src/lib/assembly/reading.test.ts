import { describe, expect, it } from "vitest";
import { readAt, scrollFor, type Page } from "./reading";

const page = (tops: number[], most: number, line = 250): Page => ({ tops, most, line });

describe("the reading line", () => {
  it("starts on the first sentence and ends on the last", () => {
    const long = page([180, 240, 300, 900, 1500, 1900, 1960], 1300);
    expect(readAt(long, 0)).toBe(0);
    expect(readAt(long, 1300)).toBe(6);
  });
  it("passes every sentence once, in order", () => {
    for (const p of [page([180, 240, 300, 900, 1500, 1900, 1960], 1300), page([120, 200, 280, 360], 60), page([400, 460, 2000], 1500)]) {
      const seen = Array.from({ length: p.most + 1 }, (_, s) => readAt(p, s));
      expect([...new Set(seen)]).toEqual(p.tops.map((_, i) => i));
      expect(seen).toEqual([...seen].sort((a, b) => a - b));
    }
  });
  it("scrolls to where a sentence is the one read", () => {
    const p = page([180, 240, 300, 900, 1500, 1900, 1960], 1300);
    p.tops.forEach((_, i) => expect(readAt(p, scrollFor(p, i))).toBe(i));
  });
  it("a page that doesn't scroll reads its first", () => {
    expect(readAt(page([100, 200], 0), 0)).toBe(0);
    expect(readAt(page([], 500), 100)).toBe(-1);
  });
});
