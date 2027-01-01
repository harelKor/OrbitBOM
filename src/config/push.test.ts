import { describe, expect, it } from "vitest";
import { canPick, choicesOf, defaultKinds, kindsOf, type PushWho } from "./push";

const who = (w: Partial<PushWho>): PushWho => ({ isAdmin: false, team: null, isMentor: false, systemId: null, ...w });

describe("Web Push choices", () => {
  it("lets each role pick its own kinds", () => {
    expect(canPick("qa", who({ team: "cad" }))).toBe(true);
    expect(canPick("qa", who({ team: "build" }))).toBe(false);
    expect(canPick("qa", who({ isAdmin: true }))).toBe(true);
    expect(canPick("comments", who({ isMentor: true }))).toBe(true);
    expect(canPick("comments", who({ team: "build" }))).toBe(true); // one given to them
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
    expect(defaultKinds(who({ team: "cad", systemId: "s1" }))).toEqual(["qa", "failed", "batch", "changed", "comments", "arrived", "issues"]);
    expect(defaultKinds(who({ isAdmin: true, isMentor: true }))).toEqual(["qa", "failed", "batch", "changed", "comments", "order", "late", "lends", "issues", "onshape", "join"]);
    expect(defaultKinds(who({ team: "build" }))).toEqual(["failed", "batch", "changed", "comments", "issues"]);
    expect(defaultKinds(who({ team: "build", machines: ["laser"] }))).toEqual(["failed", "batch", "machines", "changed", "comments", "issues"]);
    // Machines left from before they moved to CAD.
    expect(canPick("machines", who({ team: "cad", machines: ["laser"] }))).toBe(false);
  });

  it("changes only what a member switched, limited to what they can still pick", () => {
    expect(kindsOf(who({ team: "build", pushChoices: { issues: false, lends: true } }))).toEqual(["failed", "batch", "changed", "comments", "lends"]);
    // Left CAD: QA stops without touching Profile; unknown kinds are ignored.
    expect(kindsOf(who({ team: "build", pushChoices: { qa: true, nonsense: true } }))).toEqual(["failed", "batch", "changed", "comments", "issues"]);
    // Becoming a mentor, or getting a system, brings its kind.
    expect(kindsOf(who({ team: "cad", isMentor: true, systemId: "s1", pushChoices: { qa: false } }))).toEqual(["failed", "batch", "changed", "comments", "arrived", "issues"]);
  });

  it("keeps what a list saved before said, and adds the kinds it didn't know", () => {
    // Lends ticked, issues and failed not; saved before "changed" was there.
    expect(kindsOf(who({ team: "build", pushKinds: ["lends"] }))).toEqual(["batch", "changed", "comments", "lends"]);
    // An admin's list with one of the three newest: the other two were unticked.
    expect(choicesOf(who({ isAdmin: true, pushKinds: ["qa", "late"] }))).toEqual({ qa: true, failed: false, changed: false, order: false, late: true, lends: false, issues: false, onshape: false, join: false });
    // Everything off stays off, but for what is new since.
    expect(kindsOf(who({ team: "cad", pushKinds: [] }))).toEqual(["batch", "comments"]);
    // A mentor could have ticked it then, and didn't.
    expect(kindsOf(who({ team: "cad", isMentor: true, pushKinds: [] }))).toEqual(["batch"]);
    // A new choice wins over the old list.
    expect(kindsOf(who({ team: "build", pushKinds: ["lends"], pushChoices: { lends: false } }))).toEqual(["failed", "batch", "changed", "comments", "issues"]);
  });
});
