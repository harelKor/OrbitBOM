import { describe, expect, it } from "vitest";
import { quickStatus } from "./status";

const cad = { team: true, approver: false, author: false };
const mentor = { team: true, approver: true, author: false };

describe("quickStatus", () => {
  it("takes an open comment, then hands it to a mentor", () => {
    expect(quickStatus("open", cad)).toBe("on_it");
    expect(quickStatus("on_it", cad)).toBe("to_check");
    expect(quickStatus("to_check", cad)).toBeNull();
  });

  it("goes straight to Done for whoever approves", () => {
    expect(quickStatus("open", mentor)).toBe("on_it");
    expect(quickStatus("on_it", mentor)).toBe("done");
    expect(quickStatus("done", mentor)).toBeNull();
  });

  it("isn't there for someone who can't change the status, but is for its author", () => {
    const other = { team: false, approver: false, author: false };
    expect(quickStatus("open", other)).toBeNull();
    expect(quickStatus("on_it", { ...other, author: true })).toBe("to_check");
  });
});
