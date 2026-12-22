import { describe, expect, it } from "vitest";
import { listProblems } from "@/lib/hebrew/translate";
import { HEBREW } from "./hebrew";

// Hebrew mode's word list (plan/hebrew-mode.md): every value filled in and every {placeholder} of
// the English kept in the Hebrew. Duplicate keys fail the typecheck. Missing words are not a
// failure (`npm run hebrew:missing` lists them).
describe("Hebrew word list", () => {
  it("has no empty values or lost placeholders", () => {
    expect(listProblems(HEBREW)).toEqual([]);
  });
});
