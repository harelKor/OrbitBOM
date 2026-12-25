import { describe, expect, it } from "vitest";
import { connection } from "./connection";
import { safeAction } from "./safeAction";

describe("safeAction", () => {
  it("passes a result through", async () => {
    expect(await safeAction(async (): Promise<{ error?: string; message?: string }> => ({ message: "ok" }))).toEqual({ message: "ok" });
    expect(await safeAction(async () => ({ error: "Unknown item." }))).toEqual({ error: "Unknown item." });
  });

  it("turns a throw into Not saved", async () => {
    expect(await safeAction(async () => Promise.reject(new TypeError("Failed to fetch")))).toEqual({ error: "Not saved. Check the connection and try again.", dropped: true });
    expect(await safeAction(async () => Promise.reject(new Error("You can't change stock.")))).toEqual({ error: "Not saved. You can't change stock." });
  });

  it("says to reload when the page is from before a deploy", async () => {
    const r = await safeAction(async () => Promise.reject(new Error('Server Action "40ab" was not found on the server. \nRead more: https://nextjs.org/docs')));
    expect(r).toEqual({ error: "Not saved: OrbitParts was updated. Reload the page and try again." });
    expect(connection().updated).toBe(true);
  });
});
