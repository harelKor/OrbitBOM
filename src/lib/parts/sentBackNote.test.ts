import { describe, expect, it } from "vitest";
import { newestReason, sentBackNote, withReason } from "./sentBackNote";

describe("why a part was sent back", () => {
  it("joins the note as a paragraph of its own", () => {
    expect(withReason(null, "Reproduction", "too small")).toBe("Reproduction: too small");
    expect(withReason("Deburr \n", "Secondary Production", "bore")).toBe("Deburr\n\nSecondary Production: bore");
  });
  it("starts with the newest reason, without the status", () => {
    const note = "Deburr\n\nReproduction: too small\n\nSecondary Production: bore\nby 1 mm\n\nCall Dan";
    expect(newestReason(note)).toBe("bore");
    expect(sentBackNote(note)).toBe("bore\nby 1 mm\n\nDeburr\n\ntoo small\n\nCall Dan");
    expect(sentBackNote("Deburr")).toBe("Deburr");
    expect(sentBackNote(null)).toBe("");
    expect(newestReason("Deburr")).toBeNull();
  });
});
