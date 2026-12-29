import { afterEach, describe, expect, it, vi } from "vitest";
import { crashReport, reportCrash } from "./reportCrash";

afterEach(() => vi.unstubAllGlobals());

describe("a crash in the browser", () => {
  it("is told with where it happened, and not when the server knows of it", () => {
    const err = new TypeError("x is undefined");
    err.stack = "TypeError: x is undefined\n    at Card (https://site/_next/a.js:1:2)\n    at div";
    expect(crashReport(err)?.message).toBe("TypeError: x is undefined | at Card (https://site/_next/a.js:1:2) | at div");
    expect(crashReport("odd")).toEqual({ message: "odd" });
    expect(crashReport(Object.assign(new Error("masked"), { digest: "123" }))).toBeNull();
  });

  it("is sent once, and a few at most", () => {
    const send = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", send);
    vi.stubGlobal("window", { location: { pathname: "/fab" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const same = new Error("same");
    for (let i = 0; i < 50; i++) reportCrash(same);
    expect(send).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 50; i++) reportCrash(new Error(`other ${i}`));
    expect(send).toHaveBeenCalledTimes(5);
  });
});
