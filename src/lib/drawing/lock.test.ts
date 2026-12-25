import { describe, expect, it } from "vitest";
import type { DrawingLock } from "@/db/schema";
import type { StatusInput } from "@/lib/status";
import { canEditDrawing, changeFlag, drawingState, isReleased, lockInfo, relocked, savedWhileOpen, seen, shopCopy, unlocked } from "./lock";
import type { Part } from "./read";

const part: StatusInput & { releasedSnapshot: { quantity: number } | null } = {
  classification: "inhouse",
  quantity: 2,
  designState: "Released",
  process1: "laser",
  doneProcess1: 0,
  addedProcesses: [],
  qaHeld: false,
  cotsQa: false,
  releasedSnapshot: { quantity: 2 },
};
const geometry = { reader: 1 } as unknown as Part;
const row = { rev: "r1", part: geometry, edits: { text: { n1: "old" } }, updatedAt: new Date("2026-12-01T00:00:00Z"), released: null, lock: null };
const T1 = "2026-12-21T10:00:00.000Z";
const T2 = "2026-12-21T11:00:00.000Z";
const T3 = "2026-12-21T12:00:00.000Z";

describe("isReleased", () => {
  it("is released while it has a fab lock and isn't Not Started", () => {
    expect(isReleased(part)).toBe(true);
    expect(isReleased({ ...part, designState: "In Stock" })).toBe(true);
    expect(isReleased({ ...part, designState: "Reproduction" })).toBe(true);
  });
  it("isn't before its first release, after a move back to Not Started, or when bought", () => {
    expect(isReleased({ ...part, releasedSnapshot: null })).toBe(false);
    expect(isReleased({ ...part, designState: "Not Started" })).toBe(false);
    expect(isReleased({ ...part, classification: "cots" })).toBe(false);
  });
});

describe("drawingState", () => {
  it("locks a released part's drawing until it's unlocked", () => {
    expect(drawingState(false, null)).toBe("free");
    expect(drawingState(true, null)).toBe("locked");
    expect(drawingState(true, { changedAt: T1, seenAt: T2 })).toBe("locked");
    expect(drawingState(true, { unlockedAt: T1, reason: "hole" })).toBe("open");
    // An unlock left from before a move back to Not Started doesn't matter.
    expect(drawingState(false, { unlockedAt: T1 })).toBe("free");
    expect(canEditDrawing("locked")).toBe(false);
    expect(canEditDrawing("open")).toBe(true);
    expect(canEditDrawing("free")).toBe(true);
  });
});

describe("unlock, save, lock again, Got it", () => {
  const who = { id: "m1", name: "Noa" };

  it("keeps the drawing as released for the shop when it's unlocked", () => {
    const u = unlocked(row, who, "hole moved", T1);
    expect(u.released).toEqual({ rev: "r1", part: geometry, edits: { text: { n1: "old" } }, updatedAt: "2026-12-01T00:00:00.000Z" });
    expect(u.lock).toEqual({ unlockedAt: T1, unlockedBy: "m1", unlockedByName: "Noa", reason: "hole moved" });
    expect(drawingState(true, u.lock)).toBe("open");
    expect(changeFlag(true, u.lock)).toBe(false); // unlocking alone changes nothing for the shop
  });

  it("serves the shop the kept copy while unlocked, the drawing itself otherwise", () => {
    const u = unlocked(row, who, "hole", T1);
    const edited = { ...row, edits: { text: { n1: "new" } }, released: u.released, lock: u.lock };
    expect(shopCopy(edited, true)).toMatchObject({ edits: { text: { n1: "old" } }, kept: true });
    expect(shopCopy(edited, false)).toMatchObject({ edits: { text: { n1: "new" } }, kept: false });
    expect(shopCopy(row, true)).toMatchObject({ edits: { text: { n1: "old" } }, kept: false });
  });

  it("flags a save after unlocking until the shop has seen it", () => {
    const u = unlocked(row, who, "hole", T1);
    const saved = savedWhileOpen(u.lock, true, T2)!;
    expect(changeFlag(true, saved)).toBe(true);
    expect(changeFlag(false, saved)).toBe(false);
    const gotIt = seen(saved, "m2", T3)!;
    expect(changeFlag(true, gotIt)).toBe(false);
    // Another save after Got it flags it again.
    expect(changeFlag(true, savedWhileOpen(gotIt, true, "2026-12-21T13:00:00.000Z"))).toBe(true);
  });

  it("doesn't flag saves to a drawing made after release (the shop already sees it as it is)", () => {
    const made: DrawingLock = { unlockedAt: T1, reason: "Made after release" };
    expect(changeFlag(true, savedWhileOpen(made, false, T2))).toBe(false);
  });

  it("lock again keeps the flag only when something changed", () => {
    const u = unlocked(row, who, "hole", T1);
    expect(relocked(u.lock)).toBeNull();
    const after = relocked(savedWhileOpen(u.lock, true, T2));
    // The shop still reads who changed it and why, until Got it.
    expect(after).toEqual({ changedAt: T2, reason: "hole", unlockedByName: "Noa" });
    expect(lockInfo(true, after)).toMatchObject({ state: "locked", reason: "hole", by: "Noa", changed: true });
    expect(lockInfo(true, seen(after, "m2", T3, T2))).toEqual({ state: "locked", changed: false, changedAt: T2 });
    expect(drawingState(true, after)).toBe("locked");
    expect(changeFlag(true, after)).toBe(true);
  });

  it("keeps a change flagged that was saved while the shop looked at the one before", () => {
    const shown = savedWhileOpen(unlocked(row, who, "hole", T1).lock, true, T2)!;
    const later = savedWhileOpen(shown, true, T3);
    const T4 = "2026-12-21T13:00:00.000Z";
    expect(changeFlag(true, seen(later, "m2", T4, shown.changedAt))).toBe(true);
    expect(changeFlag(true, seen(later, "m2", T4, later!.changedAt))).toBe(false);
    // A time from the future is taken as now.
    expect(seen(shown, "m2", T3, "2030-01-01T00:00:00.000Z")!.seenAt).toBe(T3);
  });

  it("a second unlock keeps the copy kept the first time", () => {
    const first = unlocked(row, who, "hole", T1);
    const again = unlocked({ ...row, edits: { text: { n1: "new" } }, released: first.released, lock: first.lock }, who, "again", T2);
    expect(again.released.edits).toEqual({ text: { n1: "old" } });
  });

  it("tells the windows the state, who unlocked it and why", () => {
    const u = unlocked(row, who, "hole", T1);
    expect(lockInfo(true, savedWhileOpen(u.lock, true, T2))).toEqual({ state: "open", reason: "hole", by: "Noa", at: T1, changed: true, changedAt: T2 });
    expect(lockInfo(true, null)).toEqual({ state: "locked", changed: false });
    expect(lockInfo(false, null)).toEqual({ state: "free", changed: false });
  });
});
