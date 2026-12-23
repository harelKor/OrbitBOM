import { describe, expect, it } from "vitest";
import { keepSame } from "./same";

const part = (id: string, quantity = 1) => ({ id, quantity, made: new Date(5), files: [{ id: "f", type: "drawing" }], note: null });

describe("keepSame", () => {
  it("hands back the old object when nothing changed", () => {
    const prev = [part("a"), part("b")];
    expect(keepSame(prev, [part("a"), part("b")])).toBe(prev);
  });
  it("keeps the unchanged items and takes the changed one", () => {
    const prev = [part("a"), part("b")];
    const next = keepSame(prev, [part("a"), part("b", 2)]);
    expect(next).not.toBe(prev);
    expect(next[0]).toBe(prev[0]);
    expect(next[1]).toEqual(part("b", 2));
    expect(next[1].files).toBe(prev[1].files);
    expect(prev[1].quantity).toBe(1);
  });
  it("matches by id when the list was re-sorted, grew or shrank", () => {
    const prev = [part("a"), part("b")];
    const sorted = keepSame(prev, [part("b"), part("a")]);
    expect(sorted.map((p) => p.id)).toEqual(["b", "a"]);
    expect(sorted[0]).toBe(prev[1]);
    expect(keepSame(prev, [part("a")])).toEqual([part("a")]);
    expect(keepSame(prev, [part("c"), part("a"), part("b")])[1]).toBe(prev[0]);
  });
  it("sees added, removed and undefined fields, dates and empty values", () => {
    expect(keepSame({ a: 1 } as object, { a: 1, b: undefined })).toEqual({ a: 1, b: undefined });
    expect(Object.keys(keepSame({ a: 1 } as object, { a: 1, b: undefined }))).toEqual(["a", "b"]);
    expect(Object.keys(keepSame({ a: undefined } as object, { b: undefined }))).toEqual(["b"]);
    expect(keepSame({ d: new Date(1) }, { d: new Date(2) }).d.getTime()).toBe(2);
    expect(keepSame(null, [])).toEqual([]);
    expect(keepSame([1, 2], { 0: 1 } as unknown)).toEqual({ 0: 1 });
    const m = new Map([["a", 1]]);
    expect(keepSame(new Map([["a", 1]]), m)).toBe(m);
  });
});
