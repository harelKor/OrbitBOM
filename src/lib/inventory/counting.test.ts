import { describe, expect, it } from "vitest";
import { COTS_IN_STOCK } from "@/config/cots";
import { amongCounted, elsewhere, heldGroups, heldUnits } from "./counting";
import { awayOf, type UsagePart } from "./usage";
import { countInDrawer, countingSum, heldVariant, type ItemVariant } from "./variants";

const part = (partId: string, systemName: string, quantity: number, over: Partial<UsagePart> = {}): UsagePart => ({ partId, inventoryItemId: "i", quantity, robotId: "a", robotName: "Robot A", systemName, partName: "Bearing", status: COTS_IN_STOCK, ...over });
const of = (...parts: UsagePart[]) => ({ usage: { parts } });

describe("a count of the drawer", () => {
  it("4 bearings that arrived for the Intake and still lie there are 4, not 8", () => {
    const units = heldUnits(of(part("p", "Intake", 4)));
    expect(4 + elsewhere(units)).toBe(4);
    // The Intake has them after all: the 4 in the drawer are others.
    expect(4 + elsewhere(units, { "p:here": false })).toBe(8);
    // An empty drawer is an empty drawer.
    expect(0 + elsewhere(units)).toBe(0);
  });

  it("adds what left the drawer: taken, sent to assembly, in the robot", () => {
    expect(awayOf({ quantity: 8, taken: 3, inRobot: 2 })).toBe(3); // some of the taken ones are in already
    expect(awayOf({ quantity: 8, sent: true })).toBe(8);
    expect(awayOf({ quantity: 2, inRobot: 5 })).toBe(2);
    expect(awayOf({ quantity: 2 })).toBe(0);
    const units = heldUnits(of(part("p", "Intake", 4), part("q", "Climber", 6, { away: 6 }), part("r", "Arm", 8, { status: "Released", taken: 3, away: 3 }), part("s", "Wrist", 5, { status: "Released" })));
    expect(elsewhere(units)).toBe(9);
    expect(amongCounted(units)).toBe(4);
  });

  it("splits one system's units that are only partly in the robot", () => {
    expect(heldUnits(of(part("p", "Intake", 4, { away: 1 })))).toEqual([
      { key: "p:here", name: "Intake", n: 3, here: true },
      { key: "p:away", name: "Intake", n: 1, here: false },
    ]);
  });

  it("has nothing to ask when nothing is held, or for a sheet", () => {
    expect(heldUnits(of(part("p", "Intake", 4, { status: "Released" })))).toEqual([]);
    expect(heldUnits({ usage: null })).toEqual([]);
    expect(heldUnits({ sheet: true, ...of(part("p", "Intake", 4)) })).toEqual([]);
  });

  it("asks two things at most, for six systems", () => {
    const names = ["Intake", "Arm", "Wrist", "Climber", "Shooter", "Hood"];
    const units = heldUnits(of(...names.map((n, i) => part(`p${i}`, n, i + 1, i > 3 ? { away: i + 1 } : {})), part("p9", "Intake", 2)));
    const groups = heldGroups(units);
    expect(groups.map((g) => [g.here, g.n])).toEqual([[true, 12], [false, 11]]);
    expect(groups[0].systems.map((s) => [s.name, s.n])).toEqual([["Climber", 4], ["Intake", 3], ["Wrist", 3], ["Arm", 2]]);
  });

  it("names the robot when both have some, and forgets an answer about units taken since", () => {
    expect(heldUnits(of(part("p", "Intake", 1), part("q", "Intake", 1, { robotId: "b", robotName: "Robot B" }))).map((u) => u.name)).toEqual(["Robot A · Intake", "Robot B · Intake"]);
    // Answered "in the drawer", then somebody took them: they aren't.
    expect(elsewhere(heldUnits(of(part("p", "Intake", 4, { away: 4 }))), { "p:here": true })).toBe(4);
  });
});

describe("a count of an item in several conditions", () => {
  const NEW = "c-new";
  const unc = new Set(["c-bad"]);
  const list = (n: number, used: number): ItemVariant[] => [
    { id: "used", conditionId: "c-used", count: used, note: null },
    { id: "new", conditionId: NEW, count: n, note: null },
    { id: "bad", conditionId: "c-bad", count: 1, note: null },
  ];
  const count = (v: ItemVariant[], id: string, n: number, away: number, heldIn?: string) => countInDrawer(v, id, n, { any: true, away, heldIn }, unc, NEW);
  const total = (v: ItemVariant[]) => countingSum(v, unc);

  it("adds what left the drawer once, whichever is counted first", () => {
    for (const [n, used] of [[5, 5], [2, 5], [2, 3], [0, 9], [9, 0]])
      for (const [a, b] of [[1, 3], [0, 0], [6, 5], [0, 7]]) {
        expect(total(count(count(list(n, used), "new", a, 4), "used", b, 4))).toBe(a + b + 4);
        expect(total(count(count(list(n, used), "used", b, 4), "new", a, 4))).toBe(a + b + 4);
      }
  });

  it("moves them when the member says they're of another condition", () => {
    const first = count(list(5, 5), "used", 3, 4);
    expect(first.map((v) => v.count)).toEqual([3, 5, 1]);
    const then = count(first, "new", 1, 4, "used");
    expect(then.map((v) => v.count)).toEqual([7, 1, 1]);
    expect(heldVariant(then, 4, unc, NEW)?.id).toBe("used");
  });

  it("adds nothing for units still in the drawer, and never to a Defective one", () => {
    expect(count(list(4, 0), "new", 4, 0).find((v) => v.id === "new")!.count).toBe(4);
    expect(count(list(4, 0), "bad", 3, 4).map((v) => v.count)).toEqual([0, 4, 3]);
  });

  it("is a plain set when no system has any", () => {
    expect(countInDrawer(list(4, 2), "new", 6, { any: false, away: 0 }, unc, NEW)).toEqual(list(6, 2));
  });
});
