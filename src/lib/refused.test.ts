import { createReactServerErrorHandler } from "next/dist/server/app-render/create-error-handler";
import { describe, expect, it } from "vitest";
import { RefusedError, isRefusedDigest, refusedReason } from "./refused";
import { notSavedMessage } from "./safeAction";

// What the browser gets of an error thrown by an action in production: a text of Next's, and the digest.
const inBrowser = (digest: string) => Object.assign(new Error("An error occurred in the Server Components render. The specific message is omitted in production builds"), { digest });

describe("a refused action", () => {
  it("says why, from the digest alone", () => {
    const err = inBrowser(new RefusedError("You can't remove yourself.").digest);
    expect(refusedReason(err)).toBe("You can't remove yourself.");
    expect(notSavedMessage(err)).toBe("You can't remove yourself.");
  });

  it("isn't mixed up with a real error", () => {
    expect(isRefusedDigest("2837465")).toBe(false);
    expect(refusedReason(inBrowser("2837465"))).toBeNull();
    expect(refusedReason(null)).toBeNull();
    expect(notSavedMessage(inBrowser("2837465"))).toMatch(/^Not saved/);
  });

  // Next makes a digest of its own only for an error without one. A Next that changed that would hide
  // the reason and raise the health alarm again.
  it("keeps its digest through Next's production error handler", () => {
    const handler = createReactServerErrorHandler(false, false, new Map(), () => {}, undefined);
    const err = new RefusedError("No.");
    expect(handler(err)).toBe(err.digest);
  });
});
