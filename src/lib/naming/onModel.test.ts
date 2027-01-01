import { describe, expect, it } from "vitest";
import { matchParts, pickedOrder, plainName, writeNames, type Want } from "./onModel";

const D = "a".repeat(24);
const E = "b".repeat(24);
const key = (p: string, e = E) => `${D}:${e}:${p}`;

describe("matchParts", () => {
  const bom = (id: string, k: string, ...names: string[]) => ({ id, key: key(k), names });
  it("goes by key, and takes a name OrbitParts wrote as ours", () => {
    const m = matchParts([bom("1", "A", "Plate", "1690-27-311-01A")], new Map([[key("A"), "1690-27-311-01A"]]));
    expect(m.get("1")).toEqual({ key: key("A"), said: null });
  });
  it("follows names when a Derive's update shuffled the ids", () => {
    const m = matchParts([bom("1", "A", "Left"), bom("2", "B", "Right")], new Map([[key("B"), "Left"], [key("C"), "Right"]]));
    expect([m.get("1")?.key, m.get("2")?.key]).toEqual([key("B"), key("C")]);
  });
  it("never guesses between two parts of one name, or across Part Studios", () => {
    const other = "c".repeat(24);
    const m = matchParts([bom("1", "A", "Plate"), bom("2", "B", "Hook")], new Map([[key("X"), "Plate"], [key("Y"), "Plate"], [key("Z", other), "Hook"]]));
    expect(m.size).toBe(0);
  });
  it("says when somebody renamed the part in Onshape", () => {
    expect(matchParts([bom("1", "A", "Plate")], new Map([[key("A"), "My plate"]])).get("1")).toEqual({ key: key("A"), said: "My plate" });
  });
  it("reads a copy's name", () => expect([plainName("Plate <12>"), plainName("60T <belt>")]).toEqual(["Plate", "60T <belt>"]));
});

it("numbers a box of parts from the biggest, each next one the nearest", () => {
  const at: Record<string, [number, number]> = { far: [100, 2], big: [0, 9], near: [10, 1], mid: [50, 3] };
  expect(pickedOrder(["none", "far", "mid", "near", "big"], (id) => (at[id] ? { c: [at[id][0], 0, 0], size: at[id][1] } : null))).toEqual(["big", "near", "mid", "far", "none"]);
});

describe("writeNames", () => {
  // Onshape as it answered on 2027-01-01: one request a Part Studio, an answer per part, in its own order.
  const onshape = (names: Record<string, string>, fail: (n: number) => Error | null = () => null) => {
    let posts = 0;
    const call = async (method: string, path: string, data?: unknown) => {
      if (method === "GET") return { next: null, items: Object.entries(names).map(([partId, value]) => ({ partId, href: `https://x/api${path}/${encodeURIComponent(partId)}/pi/1?configuration=default`, properties: [{ name: "Name", propertyId: "n", value }] })) };
      const bad = fail(++posts);
      const items = (data as { items: { partId: string; href: string; properties: { value: string }[] }[] }).items;
      if (bad && !/late/.test(bad.message)) throw bad;
      const out = items.map((i) => (i.partId === "gone" ? { href: i.href, status: "NOT_FOUND", errorMessage: "Part not found" } : ((names[i.partId] = i.properties[0].value), { href: i.href, status: "SUCCEEDED" })));
      if (bad) throw bad;
      return { status: "x", items: out.reverse() };
    };
    return { call, posts: () => posts };
  };
  const want = (p: string, to: string, ...expected: string[]): Want => ({ id: p, key: key(p), to, expected });
  const at = { did: D, wid: "w" };
  const ids = (l: { id: string }[]) => l.map((x) => x.id);

  it("writes, skips what's already so, and asks about somebody else's name", async () => {
    const names = { "A+/": "Plate", B: "new", C: "My own", gone: "G" };
    const o = onshape(names);
    const told: string[] = [];
    const r = await writeNames(o.call, at, [want("A+/", "a1", "Plate"), want("B", "new", "old"), want("C", "c1", "Hook"), want("gone", "g1", "G"), want("none", "n1")], { written: (l) => void told.push(...ids(l)) });
    expect([ids(r.written), ids(r.same), r.other.map((x) => x.now), r.failed.map((f) => f.want.id)]).toEqual([["A+/"], ["B"], ["My own"], ["none", "gone"]]);
    expect(names["A+/"]).toBe("a1");
    expect(names.C).toBe("My own");
    expect(told.sort()).toEqual(["A+/", "B"]);
  });
  it("waits when Onshape says slow down, and reads what it has after a lost answer", async () => {
    const slow = onshape({ A: "x" }, (n) => (n === 1 ? new Error("Onshape answered 429.") : null));
    const waits: number[] = [];
    const r = await writeNames(slow.call, at, [want("A", "a1", "x")], {}, async (ms) => waits.push(ms));
    expect([ids(r.written), waits.length]).toEqual([["A"], 1]);
    const lost = await writeNames(onshape({ A: "x" }, () => new Error("late")).call, at, [want("A", "a1", "x")]);
    expect(ids(lost.written)).toEqual(["A"]);
    const refused = await writeNames(onshape({ A: "x" }, () => new Error("Onshape answered 403.")).call, at, [want("A", "a1", "x")]);
    expect(refused.failed[0].why).toContain("403");
  });
});
