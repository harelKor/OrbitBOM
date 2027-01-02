import { describe, expect, it } from "vitest";
import { itemsOfDay, NEAR, pointsFor, RIGHT, streak, today } from "./find";

const shelf = Array.from({ length: 60 }, (_, i) => ({ id: `item-${i}`, place: `p${i % 20}`, picture: i % 3 !== 0 }));

describe("itemsOfDay", () => {
  it("is the same five for everyone, each in a place of its own, and others the next day", () => {
    const a = itemsOfDay(shelf, "2027-01-02");
    expect(a).toHaveLength(5);
    expect(itemsOfDay([...shelf].reverse(), "2027-01-02")).toEqual(a);
    expect(new Set(a.map((i) => i.place)).size).toBe(5);
    expect(a.every((i) => i.picture)).toBe(true);
    expect(itemsOfDay(shelf, "2027-01-03").map((i) => i.id)).not.toEqual(a.map((i) => i.id));
  });
  it("has no game with hardly any places", () => expect(itemsOfDay(shelf.slice(0, 2), "2027-01-02")).toEqual([]));
});

it("gives all for the drawer, a little for its zone", () => {
  const zoneOf = (id: string) => ({ a1: "a", a2: "a", b1: "b", a: "a" })[id];
  expect(pointsFor("a1", "a1", zoneOf)).toBe(RIGHT);
  expect(pointsFor("a2", "a1", zoneOf)).toBe(NEAR);
  expect(pointsFor("a", "a1", zoneOf)).toBe(NEAR);
  expect(pointsFor("b1", "a1", zoneOf)).toBe(0);
  expect(pointsFor(null, "a1", zoneOf)).toBe(0);
  expect(pointsFor("gone", "a1", zoneOf)).toBe(0);
});

it("counts days in a row, over a month's end, with today still to play", () => {
  expect(streak(["2027-01-01", "2026-12-31", "2026-12-29"], "2027-01-02")).toBe(2);
  expect(streak(["2027-01-02", "2027-01-01"], "2027-01-02")).toBe(2);
  expect(streak(["2026-12-31"], "2027-01-02")).toBe(0);
});

it("turns the day at midnight in Israel", () => expect(today(new Date("2027-01-01T22:30:00Z"))).toBe("2027-01-02"));
