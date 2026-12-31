import { expect, it } from "vitest";
import { spreadArrived } from "@/lib/cotsArrival";
import { afterArrival, waitingGroups, whoFor, type ArrivalLine } from "./unpack";

const line = (partId: string, key: string, amount: number, over: Partial<ArrivalLine> = {}): ArrivalLine => ({ partId, key, itemId: key, title: key, thumbUrl: null, robot: "Robot A", system: partId, amount, ...over });
const arrive = (lines: ArrivalLine[], key: string, came: number) => {
  const g = waitingGroups(lines).find((x) => x.key === key)!;
  return afterArrival(lines, spreadArrived(g.lines.map((l) => ({ id: l.partId, amount: l.amount })), came));
};
const left = (lines: ArrivalLine[]) => waitingGroups(lines).map((g) => [g.key, g.left]);

it("asks once for an item ordered for several systems, and shares it out", () => {
  const lines = [line("a", "bearing", 4), line("x", "hub", 1), line("b", "bearing", 8), line("c", "bearing", 8)];
  expect(left(lines)).toEqual([["bearing", 20], ["hub", 1]]);
  expect(left(arrive(lines, "bearing", 20))).toEqual([["hub", 1]]);
  // More than was ordered is still all of it.
  expect(left(arrive(lines, "bearing", 25))).toEqual([["hub", 1]]);
});

it("keeps what didn't come for the next box", () => {
  let lines = [line("a", "bearing", 4), line("b", "bearing", 8)];
  lines = arrive(lines, "bearing", 6);
  expect(left(lines)).toEqual([["bearing", 6]]);
  expect(lines.map((l) => [l.amount, !!l.done])).toEqual([[0, true], [6, false]]);
  expect(left(arrive(lines, "bearing", 6))).toEqual([]);
});

it("a line ordered on another one's amount comes with the last of it", () => {
  const lines = [line("a", "bearing", 12), line("b", "bearing", 0)];
  expect(left(lines)).toEqual([["bearing", 12]]);
  const some = arrive(lines, "bearing", 5);
  expect(some[1].done).toBeUndefined();
  expect(arrive(some, "bearing", 7).every((l) => l.done)).toBe(true);
});

it("says who it's for", () => {
  expect(whoFor([line("Drive", "k", 1), line("Intake", "k", 1), line("Arm", "k", 1, { robot: "Robot B" })])).toBe("Robot A · Drive, Intake; Robot B · Arm");
  expect(whoFor([line("Drive", "k", 1, { robot: null, system: null })])).toBe("");
});
