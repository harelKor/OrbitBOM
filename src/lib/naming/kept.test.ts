import { expect, it } from "vitest";
import { type Naming, openNaming, toKeep } from "./kept";

const naming = (loose: string[], nums: Record<string, number> = {}): Naming => ({ draft: { loose, groups: [] }, letters: {}, nums, texts: {} });
const names = { a: "1690-26-300-01A", b: "1690-26-300-02A", c: "Spacer" };
const start = naming(["a", "b"]);
const mine = naming(["b", "a", "c"]);

it("keeps a draft only while it differs from the parts' own names", () => {
  expect(toKeep(start, start, names, null)).toBeNull();
  expect(openNaming(toKeep(mine, start, names, null), start, names)).toEqual({ open: mine, aside: null });
});

it("opens from the names as they are when they changed since, and offers the draft", () => {
  const kept = toKeep(mine, start, names, null);
  const renamed = { ...names, a: "1690-26-300-07A" };
  const now = naming(["b", "a"], { a: 7 });
  expect(openNaming(kept, now, renamed)).toEqual({ open: now, aside: mine });
  // Still offered the next time, with other work kept beside it.
  const again = openNaming(toKeep(now, now, renamed, mine), now, renamed);
  expect(again).toEqual({ open: now, aside: mine });
  const other = naming(["a"]);
  expect(openNaming(toKeep(other, now, renamed, mine), now, renamed)).toEqual({ open: other, aside: mine });
});

it("offers a draft kept before the names were, and not one that says the same", () => {
  expect(openNaming({ draft: mine.draft }, start, names)).toEqual({ open: start, aside: mine });
  expect(openNaming({ ...start }, start, names)).toEqual({ open: start, aside: null });
});

it("isn't put off by another part's name", () => {
  expect(openNaming(toKeep(naming(["b", "a"]), start, names, null), start, { ...names, c: "Spacer 2" }).open).toEqual(naming(["b", "a"]));
});
