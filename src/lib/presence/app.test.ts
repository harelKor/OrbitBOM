import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { AWAY_MS, FOLLOW_HOLD_MS, HIDDEN_MS, beat, deviceOf, follow, inAppNow, readBeat } = await import("./app");
type Board = Parameters<typeof beat>[0];

const dana = { memberId: "m-dana", name: "Dana", avatar: null, device: "phone" as const };
const owner = { memberId: "m-owner", name: "Owner", avatar: null, device: "pc" as const };
const PART = "11111111-2222-3333-4444-555555555555";

describe("app presence", () => {
  it("reads only well-formed beats", () => {
    expect(readBeat({ tab: "short", path: "/" })).toBeNull();
    expect(readBeat({ tab: "abcdefgh12", path: "no-slash" })).toBeNull();
    expect(readBeat({ tab: "abcdefgh12", path: "/x", part: "not-a-uuid", view: "a b" })).toEqual({ tab: "abcdefgh12", path: "/x", hidden: false, part: null, view: null, gone: false });
    expect(readBeat({ tab: "abcdefgh12", path: "/x", part: PART })?.part).toBe(PART);
    expect(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)")).toBe("phone");
    expect(deviceOf(null)).toBe("pc");
  });

  it("starts a visit on a new tab or page, not on filters or the part window", () => {
    const board: Board = new Map();
    expect(beat(board, dana, { tab: "tab-dana-1", path: "/robots/r/fab" }, 0)).toMatchObject({ newVisit: true, opened: true });
    expect(beat(board, dana, { tab: "tab-dana-1", path: "/robots/r/fab?mat=alu", part: PART }, 1000)).toMatchObject({ newVisit: false, opened: false });
    expect(board.get("tab-dana-1")!.seq).toBe(2);
    expect(beat(board, dana, { tab: "tab-dana-1", path: "/inventory" }, 2000).newVisit).toBe(true);
    expect(board.get("tab-dana-1")!.since).toBe(2000);
  });

  it("never lets one member take another's tab id", () => {
    const board: Board = new Map();
    beat(board, dana, { tab: "tab-dana-1", path: "/" }, 0);
    expect(beat(board, owner, { tab: "tab-dana-1", path: "/settings" }, 10).tab).toBeNull();
    expect(board.get("tab-dana-1")!.path).toBe("/");
  });

  it("lists everyone but the owner, and drops quiet tabs", () => {
    const board: Board = new Map();
    beat(board, dana, { tab: "tab-dana-1", path: "/" }, 0);
    beat(board, dana, { tab: "tab-dana-2", path: "/pit", hidden: true }, 0);
    beat(board, owner, { tab: "tab-owner-1", path: "/activity" }, 0);
    expect(inAppNow(board, owner.memberId, 1000).map((t) => t.tab)).toEqual(["tab-dana-1", "tab-dana-2"]);
    expect(inAppNow(board, owner.memberId, AWAY_MS + 1).map((t) => t.tab)).toEqual(["tab-dana-2"]);
    expect(inAppNow(board, owner.memberId, HIDDEN_MS + 1)).toEqual([]);
    beat(board, dana, { tab: "tab-dana-3", path: "/" }, HIDDEN_MS + 2);
    beat(board, dana, { tab: "tab-dana-3", path: "/", gone: true }, HIDDEN_MS + 3);
    expect(inAppNow(board, owner.memberId, HIDDEN_MS + 4)).toEqual([]);
  });

  it("follows a tab while the owner keeps asking", () => {
    const board: Board = new Map();
    beat(board, dana, { tab: "tab-dana-1", path: "/robots/r/cad-review" }, 0);
    expect(beat(board, dana, { tab: "tab-dana-1", path: "/robots/r/cad-review" }, 100).followed).toBe(false);
    expect(follow(board, "tab-dana-1", 200)).toMatchObject({ name: "Dana", path: "/robots/r/cad-review", view: null });
    expect(beat(board, dana, { tab: "tab-dana-1", path: "/robots/r/cad-review", view: "abc" }, 300).followed).toBe(true);
    expect(follow(board, "tab-dana-1", 400)?.view).toBe("abc");
    expect(beat(board, dana, { tab: "tab-dana-1", path: "/robots/r/cad-review" }, 400 + FOLLOW_HOLD_MS + 1).followed).toBe(false);
    expect(follow(board, "nope", 0)).toBeNull();
  });
});
