import { describe, expect, it } from "vitest";
import { beHere, GONE_MS, seen, type Board } from "./presence";

const me = (id: string, presenting = false) => ({ id, name: id.toUpperCase(), avatar: null, presenting });

describe("presence", () => {
  it("lists the others on the page and forgets those gone quiet", () => {
    const board: Board = new Map();
    beHere(board, "r", me("a"), 0);
    beHere(board, "r", me("b"), 1000);
    expect(seen(board, "r", "a", 2000).others.map((o) => o.id)).toEqual(["b"]);
    expect(seen(board, "r", "a", 1000 + GONE_MS + 1).others).toEqual([]);
    expect(board.size).toBe(0);
  });

  it("gives followers the presenter's newest view, once per change", () => {
    const board: Board = new Map();
    beHere(board, "r", me("p", true), 0, { view: "v1", kind: "final" });
    const one = seen(board, "r", "f", 10).lead!;
    beHere(board, "r", me("p", true), 20, { view: "v1", kind: "final" });
    expect(seen(board, "r", "f", 30).lead!.seq).toBe(one.seq); // same view: nothing new to apply
    beHere(board, "r", me("p", true), 40, { view: "v2", kind: "final" });
    expect(seen(board, "r", "f", 50).lead).toMatchObject({ view: "v2", name: "P", seq: one.seq + 1 });
    expect(seen(board, "r", "p", 50).lead).toBeNull(); // not your own
    beHere(board, "r", me("p", false), 60);
    expect(seen(board, "r", "f", 70).lead).toBeNull(); // stopped presenting
  });
});
