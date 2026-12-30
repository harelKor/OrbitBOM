import { describe, expect, it } from "vitest";
import { chooseAccount } from "./accountRule";

const own = { onshapeConnected: true };
const none = { onshapeConnected: false };

describe("whose Onshape account a request runs on", () => {
  it("is the member's own when they connected one", () => {
    for (const mode of ["edit", "cad", "build"] as const) expect(chooseAccount(own, mode, { shareable: true })).toBe("own");
    expect(chooseAccount(own, "build", { get: true, shareable: true })).toBe("own");
  });

  it("is the shared one only for a member who can work", () => {
    expect(chooseAccount(none, "build", { shareable: true })).toBe("shared");
    expect(chooseAccount(none, "cad", { get: true, shareable: true })).toBe("shared");
    expect(chooseAccount(none, "none", { shareable: true })).toBe("stored");
    expect(chooseAccount(none, "build", { shareable: false })).toBe("stored");
  });

  it("serves only stored files on a GET to a member who can't work", () => {
    expect(chooseAccount(own, "none", { get: true, shareable: true })).toBe("stored");
    expect(chooseAccount(none, "none", { get: true, shareable: true })).toBe("stored");
    // A click (POST) still runs on a member's own account.
    expect(chooseAccount(own, "none", { shareable: true })).toBe("own");
  });
});
