import { describe, expect, it } from "vitest";
import { allocateToParts, computeUsage, coveredWhileWaiting, emptyUsage, withRefills, type UsagePart } from "./usage";

const part = (partId: string, robotId: string, quantity: number, status?: string): UsagePart => ({
  partId,
  inventoryItemId: "bearing",
  quantity,
  robotId,
  robotName: robotId,
  systemName: "Drive",
  partName: partId,
  status,
});

it("shares one shelf between all robots", () => {
  const usage = computeUsage(new Map([["bearing", 10]]), [part("a", "r1", 4), part("b", "r1", 8), part("c", "r2", 3)]);
  const u = usage.get("bearing")!;
  expect(u.robots).toEqual([
    { robotId: "r1", robotName: "r1", needed: 12, allocated: 10 },
    { robotId: "r2", robotName: "r2", needed: 3, allocated: 0 },
  ]);
  expect(u).toMatchObject({ need: 15, covered: 10, short: 5, free: 0 });
  expect(u.parts).toHaveLength(3);
});

it("fills parts already In Stock first, then parts being ordered", () => {
  const u = computeUsage(new Map([["bearing", 5]]), [part("a", "r1", 4), part("b", "r2", 2, "In Route"), part("c", "r2", 2, "In Stock")]).get("bearing")!;
  expect([...u.coveredOf]).toEqual([
    ["c", 2],
    ["b", 2],
    ["a", 1],
  ]);
});

it("counts the stock left over as free", () => {
  expect(computeUsage(new Map([["bearing", 9]]), [part("a", "r1", 4)]).get("bearing")).toMatchObject({ need: 4, covered: 4, short: 0, free: 5 });
});

it("gives sheet items no need", () => {
  const u = computeUsage(new Map([["bearing", 1.5]]), [part("a", "r1", 4)], new Set(["bearing"])).get("bearing")!;
  expect(u).toMatchObject({ need: 0, covered: 0, short: 0 });
  expect(u.parts).toHaveLength(1);
});

it("fills parts in order", () => {
  expect([...allocateToParts(5, [{ partId: "a", quantity: 4 }, { partId: "b", quantity: 4 }])]).toEqual([
    ["a", 4],
    ["b", 1],
  ]);
});

// Two cards on one item (2026-12-24): the shelf has 3, each needs 4, so 5 are bought whichever card
// was ordered first and whatever amount it was ordered at.
it("shows a card with a set amount what the shelf has for it, after everyone else", () => {
  const typed = { ...part("a", "r1", 10, "In Order List"), orderQty: 10 };
  const covered = (stock: number, parts: UsagePart[]) => [...computeUsage(new Map([["bearing", stock]]), parts).get("bearing")!.coveredOf];
  expect(covered(3, [typed])).toEqual([["a", 3]]);
  expect(covered(3, [typed, part("b", "r1", 4)])).toEqual([["a", 0], ["b", 3]]);
});

it("a card ordered at a set amount asks the shelf only for the rest", () => {
  const buys = (parts: UsagePart[]) => {
    const u = computeUsage(new Map([["bearing", 3]]), parts).get("bearing")!;
    return parts.reduce((n, p) => n + (p.orderQty ?? p.quantity - (u.coveredOf.get(p.partId) ?? 0)), 0);
  };
  const ordered = (id: string, status: string, orderQty: number) => ({ ...part(id, "r1", 4, status), orderQty });
  expect(buys([part("a", "r1", 4, "Released"), part("b", "r1", 4, "Released")])).toBe(5);
  expect(buys([ordered("a", "In Route", 1), part("b", "r1", 4, "Released")])).toBe(5);
  expect(buys([part("a", "r1", 4, "Released"), ordered("b", "In Route", 4)])).toBe(5);
  expect(buys([part("a", "r1", 4, "Released"), ordered("b", "In Order List", 2)])).toBe(5);
});

// Shelf 3, A and B need 4 each, so 5 are bought, whichever card is moved first and whether it waits
// on the Order List or goes straight In Route (where its amount is kept). Each step reads the
// amount the way the server does, with the card at the status it had before the move.
it("buys the shelf's shortfall once in every order of clicks", () => {
  type Card = { id: string; status: string; orderQty: number | null };
  const amount = (cards: Card[], id: string) => {
    const u = computeUsage(new Map([["bearing", 3]]), cards.map((c) => ({ ...part(c.id, "r1", 4, c.status), orderQty: c.orderQty }))).get("bearing")!;
    const c = cards.find((x) => x.id === id)!;
    return c.orderQty ?? Math.max(0, 4 - (u.coveredOf.get(id) ?? 0));
  };
  const step = (cards: Card[], id: string, to: string) => cards.map((c) => (c.id !== id ? c : { ...c, status: to, orderQty: to === "In Route" ? amount(cards, id) : c.orderQty }));
  const paths = [["In Order List", "In Route"], ["In Route"]];
  // Every way to interleave A's and B's moves.
  const merges = (a: string[][], b: string[][]): string[][][] => (!a.length ? [b] : !b.length ? [a] : [...merges(a.slice(1), b).map((m) => [a[0], ...m]), ...merges(a, b.slice(1)).map((m) => [b[0], ...m])]);
  let runs = 0;
  for (const pa of paths)
    for (const pb of paths)
      for (const order of merges(pa.map((s) => ["a", s]), pb.map((s) => ["b", s]))) {
        let cards: Card[] = [
          { id: "a", status: "Released", orderQty: null },
          { id: "b", status: "Released", orderQty: null },
        ];
        for (const [id, to] of order) cards = step(cards, id, to);
        expect(cards.reduce((n, c) => n + (c.orderQty ?? 0), 0), order.map((m) => m.join(" ")).join(", ")).toBe(5);
        runs++;
      }
  expect(runs).toBeGreaterThan(10);
});

it("gives the shelf to a card with a set amount before one that reached the Order List later", () => {
  const u = computeUsage(new Map([["bearing", 3]]), [part("a", "r1", 4, "In Order List"), { ...part("b", "r1", 4, "In Route"), orderQty: 1 }]).get("bearing")!;
  expect([...u.coveredOf]).toEqual([
    ["b", 3],
    ["a", 0],
  ]);
});

// A refill card Inventory sent, bought at a set amount: its units count for the robots' cards
// still to be bought, so a BOM line released later orders only what is still short.
describe("refill orders on their way", () => {
  const usage = (stock: number, parts: UsagePart[]) => computeUsage(new Map([["bearing", stock]]), parts).get("bearing")!;
  it("counts a refill bought before the BOM line for that line", () => {
    // Season need 20, 20 bought through the refill; then a line needing 4 is released.
    const u = withRefills(usage(0, [part("a", "r1", 4, "Released")]), [{ partId: "refill", units: 20 }], 20);
    expect(u.coming.get("a")).toBe(4);
    expect(u.orderOf.get("a")).toBe(0);
    expect(u.onOrder).toBe(20);
  });
  it("still orders a line the refill was sized around", () => {
    // Season need 30: the refill was kept at 26 while the line was ordering its own 4.
    const u = withRefills(usage(0, [part("a", "r1", 4, "Released")]), [{ partId: "refill", units: 26 }], 30);
    expect(u.coming.size).toBe(0);
    expect(u.onOrder).toBe(30);
  });
  it("shares what is left over in the shelf's order, and only with cards still to be bought", () => {
    const u = withRefills(
      usage(0, [part("a", "r1", 4, "Released"), part("b", "r1", 4, "In Order List"), { ...part("c", "r1", 4, "In Route"), orderQty: 4 }, part("d", "r1", 4)]),
      [{ partId: "refill", units: 6 }],
      16,
    );
    // Orders together: 6 + 4 + 4 + 4 = 18 for 16 missing, so 2 are over; the Order List card is first.
    expect([...u.coming]).toEqual([["b", 2]]);
    expect(u.onOrder).toBe(16);
    expect(u.orderOf.get("refill")).toBe(6);
  });
  it("covers a robot's line the refill was bought for once it is released", () => {
    // The line was Not Started when the refill was bought for the robots' 4.
    const before = withRefills(usage(0, [part("a", "r1", 4)]), [{ partId: "refill", units: 4 }], 4);
    expect(before.coming.size).toBe(0);
    const after = withRefills(usage(0, [part("a", "r1", 4, "Released")]), [{ partId: "refill", units: 4 }], 4);
    expect(after.coming.get("a")).toBe(4);
  });
});

it("an In Stock part CAD wants more of takes only what others leave", () => {
  // 10 on the shelf: a had 4 and wants 10 now, b holds its 4.
  const parts = [part("a", "r1", 10, "In Stock"), part("b", "r1", 4, "In Stock")];
  expect(coveredWhileWaiting(parts, 10, new Map([["a", 4]])).get("a")).toBe(6);
  expect(coveredWhileWaiting(parts, 14, new Map([["a", 4]])).get("a")).toBe(10);
  expect(coveredWhileWaiting([], 5, new Map()).size).toBe(0);
});

it("the order of a part CAD removed counts for an item nothing else uses", () => {
  const u = withRefills(emptyUsage(2), [{ partId: "gone", units: 4 }], 0);
  expect(u).toMatchObject({ need: 0, free: 2, onOrder: 4 });
});

it("a swapped part of the same item doesn't order the units that are already coming", () => {
  const u = withRefills(computeUsage(new Map([["bearing", 0]]), [part("new", "r1", 6, "In Order List")]).get("bearing")!, [{ partId: "gone", units: 4 }], 6);
  expect(u.coming.get("new")).toBe(4);
  expect(u.orderOf.get("new")).toBe(2);
});
