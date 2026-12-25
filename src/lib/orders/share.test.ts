import { expect, it } from "vitest";
import { shareOut } from "./share";

it("fills the parts in order and gives any extra to the last", () => {
  expect(shareOut(6, [4, 6])).toEqual([4, 2]);
  expect(shareOut(10, [4, 6])).toEqual([4, 6]);
  expect(shareOut(12, [4, 6])).toEqual([4, 8]);
  expect(shareOut(0, [4, 6])).toEqual([0, 0]);
  expect(shareOut(3, [0, 5])).toEqual([0, 3]);
});
