import { describe, expect, it, vi } from "vitest";

describe("processState", () => {
  it("gives every copy of a module the same value", async () => {
    const first = await import("./processState");
    // A second copy of the module, as when the build puts it in two bundles.
    vi.resetModules();
    const second = await import("./processState");
    expect(second).not.toBe(first);

    let made = 0;
    const a = first.processState("test:queue", () => (made++, new Map<string, number>()));
    const b = second.processState("test:queue", () => (made++, new Map<string, number>()));
    expect(b).toBe(a);
    expect(made).toBe(1);
    a.set("robot", 1);
    expect(b.get("robot")).toBe(1);
  });

  it("keeps values under different keys apart", async () => {
    const { processState } = await import("./processState");
    const x = processState("test:x", () => ({ at: 1 }));
    const y = processState("test:y", () => ({ at: 2 }));
    expect(x).not.toBe(y);
    expect(processState("test:x", () => ({ at: 3 })).at).toBe(1);
  });
});
