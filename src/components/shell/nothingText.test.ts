import { describe, expect, it } from "vitest";
import { nothingText } from "./nothingText";

describe("an empty list", () => {
  it("says its own text with no search", () => {
    expect(nothingText("", "No parts are waiting to be made.")).toBe("No parts are waiting to be made.");
    expect(nothingText("  ", "Nothing is waiting here.")).toBe("Nothing is waiting here.");
  });
  it("says the search is why while one is set", () => {
    expect(nothingText(" gusset ", "No parts are waiting to be made.")).toBe("Nothing here matches “gusset”.");
  });
});
