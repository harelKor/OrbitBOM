import { describe, expect, it } from "vitest";
import { clone } from "./clone";

describe("clone", () => {
  const row = () => ({
    part: { id: "a", quantity: 2, note: null, missing: undefined, on: true, at: new Date("2026-12-23T10:00:00Z"), links: [{ url: "https://x", price: 1.5 }], geometry: { shape: { kind: "plate", t: 3 } } },
    tags: new Set(["a", "b"]),
    byId: new Map([["a", { n: 1 }]]),
  });

  it("gives what structuredClone gives", () => {
    const rows = [row(), row()];
    expect(clone(rows)).toStrictEqual(structuredClone(rows));
  });

  it("shares nothing with the kept value", () => {
    const kept = row();
    const copy = clone(kept);
    copy.part.links[0].url = "changed";
    copy.part.at.setFullYear(2000);
    copy.tags.add("c");
    copy.byId.get("a")!.n = 9;
    expect(kept).toStrictEqual(row());
  });

  it("leaves anything that isn't plain data to structuredClone", () => {
    const bytes = { file: new Uint8Array([1, 2, 3]) };
    const copy = clone(bytes);
    expect(copy).toStrictEqual(bytes);
    expect(copy.file).not.toBe(bytes.file);
    const loop: { self?: unknown } = {};
    loop.self = loop;
    const copied = clone(loop);
    expect(copied.self).toBe(copied);
    expect(() => clone({ f: () => 1 })).toThrow();
  });
});
