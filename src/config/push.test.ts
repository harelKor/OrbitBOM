import { describe, expect, it } from "vitest";
import { canPick, defaultKinds, kindsOf, type PushWho } from "./push";

const who = (w: Partial<PushWho>): PushWho => ({ isAdmin: false, team: null, isMentor: false, systemId: null, ...w });

describe("Web Push choices", () => {
  it("lets each role pick its own kinds", () => {
    expect(canPick("qa", who({ team: "cad" }))).toBe(true);
    expect(canPick("qa", who({ team: "build" }))).toBe(false);
    expect(canPick("qa", who({ isAdmin: true }))).toBe(true);
    expect(canPick("comments", who({ isMentor: true }))).toBe(true);
    expect(canPick("comments", who({ team: "cad" }))).toBe(false);
    expect(canPick("arrived", who({ systemId: "s1" }))).toBe(true);
    expect(canPick("arrived", who({}))).toBe(false);
    expect(canPick("lends", who({}))).toBe(true);
    expect(canPick("onshape", who({ team: "cad" }))).toBe(false);
    expect(canPick("onshape", who({ isAdmin: true }))).toBe(true);
    expect(canPick("join", who({ isAdmin: true }))).toBe(true);
    expect(canPick("join", who({ team: "cad", isMentor: true }))).toBe(false);
    expect(canPick("changed", who({ team: "build" }))).toBe(true);
    expect(canPick("order", who({ team: "cad" }))).toBe(true);
    expect(canPick("order", who({ team: "build" }))).toBe(false);
    expect(canPick("late", who({ isAdmin: true }))).toBe(true);
  });

  it("turns on what a member can pick, overdue lends only for admins, issues for everyone", () => {
    expect(defaultKinds(who({ team: "cad", systemId: "s1" }))).toEqual(["qa", "failed", "changed", "arrived", "issues"]);
    expect(defaultKinds(who({ isAdmin: true, isMentor: true }))).toEqual(["qa", "failed", "changed", "comments", "order", "late", "lends", "issues", "onshape", "join"]);
    expect(defaultKinds(who({ team: "build" }))).toEqual(["failed", "changed", "issues"]);
  });

  it("keeps a member's own choice, limited to what they can still pick", () => {
    expect(kindsOf(who({ team: "build", pushKinds: ["lends"] }))).toEqual(["lends"]);
    expect(kindsOf(who({ team: "cad", pushKinds: [] }))).toEqual([]);
    // Left CAD: QA stops without touching Profile; unknown kinds are ignored.
    expect(kindsOf(who({ team: "build", pushKinds: ["qa", "lends", "nonsense"] }))).toEqual(["lends"]);
  });
});
