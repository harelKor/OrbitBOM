import { describe, expect, it } from "vitest";
import { decodeView, encodeToFollow, type ViewState } from "@/components/viewer/viewState";
import { beHere, GONE_MS, seen, type Board } from "./presence";

const me = (id: string, presenting = false, tab = "pc") => ({ id, tab, name: id.toUpperCase(), avatar: null, presenting });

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
    expect(seen(board, "r", "f", 50).lead).toMatchObject({ view: "v2", name: "P", seq: expect.any(Number) });
    expect(seen(board, "r", "f", 50).lead!.seq).toBeGreaterThan(one.seq);
    expect(seen(board, "r", "p", 50).lead).toBeNull(); // not your own
    beHere(board, "r", me("p", false), 60);
    expect(seen(board, "r", "f", 70).lead).toBeNull(); // stopped presenting
  });

  it("goes on when the presenter has the page open on another device, and lists them once", () => {
    const board: Board = new Map();
    beHere(board, "r", me("p", true), 0, { view: "v1", kind: "final" });
    beHere(board, "r", me("p", false, "phone"), 10);
    const s = seen(board, "r", "f", 20);
    expect(s.lead).toMatchObject({ id: "p", view: "v1" });
    expect(s.others).toEqual([{ id: "p", name: "P", avatar: null, presenting: true }]);
    beHere(board, "r", me("p", false), 30); // the presenting page itself stops
    expect(seen(board, "r", "f", 40)).toMatchObject({ lead: null, led: false, others: [{ id: "p", presenting: false }] });
  });

  it("takes a view with hundreds of parts hidden, and one too long goes out without them", () => {
    const view = (hidden: number): ViewState => ({ pose: { target: [0, 0, 0], dir: [1, 0, 0], half: 1, projection: "ortho" }, vis: { hidden: Array.from({ length: hidden }, (_, i) => ({ key: `${"a".repeat(24)}:${"b".repeat(24)}:P${i}`, at: [0.12345, 0.12345, 0.12345] })), isolated: null, ghost: 0, clear: [] } });
    const board: Board = new Map();
    const sent = encodeToFollow(view(300));
    beHere(board, "r", me("p", true), 0, { view: sent, kind: "final" });
    expect(decodeView(seen(board, "r", "f", 10).lead!.view!)?.vis?.hidden).toHaveLength(300);
    const cut = decodeView(encodeToFollow(view(1500)));
    expect(cut?.pose.half).toBe(1);
    expect(cut?.vis).toBeUndefined();
  });

  it("leaves out a view the page has or doesn't follow, and says when none is there", () => {
    const board: Board = new Map();
    beHere(board, "r", me("p", true), 0);
    expect(seen(board, "r", "p", 5).led).toBe(false); // the presenter's page sends its view again
    beHere(board, "r", me("p", true), 10, { view: "v1", kind: "final" });
    expect(seen(board, "r", "p", 15)).toMatchObject({ lead: null, led: true });
    const { seq } = seen(board, "r", "f", 20, 0).lead!;
    expect(seen(board, "r", "f", 20, 0).lead!.view).toBe("v1");
    expect(seen(board, "r", "f", 20, seq).lead).toEqual({ id: "p", name: "P", kind: "final", seq });
    expect(seen(board, "r", "f", 20, "-").lead!.view).toBeUndefined();
    // Forgotten and started again: the number still goes up, so followers take the view.
    beHere(board, "r", me("p", true), 100_000, { view: "v1", kind: "final" });
    expect(seen(board, "r", "f", 100_001, seq).lead).toMatchObject({ view: "v1" });
  });
});
