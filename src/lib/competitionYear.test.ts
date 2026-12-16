import { expect, it } from "vitest";
import { competitionYear } from "./competitionYear";

it("is this year until August, next year from September", () => {
  expect(competitionYear(new Date(2027, 0, 9))).toBe(2027);
  expect(competitionYear(new Date(2027, 7, 31))).toBe(2027);
  expect(competitionYear(new Date(2026, 8, 1))).toBe(2027);
  expect(competitionYear(new Date(2026, 11, 16))).toBe(2027);
});
