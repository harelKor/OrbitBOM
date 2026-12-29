import { describe, expect, it } from "vitest";
import { goTo, meetingButtons, meetingList, newIn, placeIn, startMeeting, tally, toggleDone } from "./meeting";
import type { CommentStatus } from "./status";

const c = (id: string, system: string | null, state: CommentStatus = "open", dr = "dr") => ({ id, systemId: system && `s-${system}`, systemName: system, state, designReview: dr ? { id: dr } : null });
const all = [c("1", "Shooter"), c("2", null, "done"), c("3", "Intake", "to_check"), c("4", "Shooter", "done"), c("5", "Intake"), c("6", "Arm", "open", "other"), c("7", "Arm", "open", "")];
const ids = (list: { id: string }[]) => list.map((x) => x.id).join("");

describe("Present: a Design Review's comments one at a time", () => {
  it("only the review's, the whole robot's first, then by system, oldest first in each", () => {
    expect(ids(meetingList(all, "dr", null))).toBe("23514");
    expect(ids(meetingList(all, "other", null))).toBe("6");
    expect(startMeeting(all, "dr")).toMatchObject({ id: "2", n: 0 });
    expect(startMeeting([], "dr")).toMatchObject({ id: null });
  });

  it("goes past the last one to the end, and no further", () => {
    const list = meetingList(all, "dr", null);
    let at = startMeeting(all, "dr");
    for (let i = 0; i < 9; i++) at = goTo(at, list, placeIn(list, at) + 1);
    expect(at.id).toBeNull();
    expect(placeIn(list, at)).toBe(5);
    expect(goTo(at, list, 4).id).toBe("4");
    expect(goTo(startMeeting(all, "dr"), list, -1).id).toBe("2");
  });

  it("stays on its comment when others write, and on its place when that one is deleted", () => {
    const at = goTo(startMeeting(all, "dr"), meetingList(all, "dr", null), 2);
    expect(at.id).toBe("5");
    const more = meetingList([...all, c("8", null), c("9", "Shooter")], "dr", null);
    expect(ids(more)).toBe("2835149");
    expect(placeIn(more, at)).toBe(3);
    expect(ids(newIn(more, at.known))).toBe("89");
    expect(ids(newIn(more, goTo(at, more, 1).known))).toBe("9");
    const less = meetingList(all.filter((x) => x.id !== "5"), "dr", null);
    expect(less[placeIn(less, at)].id).toBe("1");
  });

  it("Hide done leaves out what's Done now, not what's approved after", () => {
    const at = startMeeting(all, "dr"); // on 2, Done
    const hid = toggleDone(at, all);
    expect(hid.id).toBe("3");
    const later = all.map((x) => (x.id === "3" ? { ...x, state: "done" as const } : x));
    expect(ids(meetingList(later, "dr", hid.hidden))).toBe("351");
    expect(toggleDone(hid, later)).toMatchObject({ id: "3", hidden: null });
    // Nothing left after it: the end.
    expect(toggleDone(goTo(at, meetingList(all, "dr", null), 4), all).id).toBeNull();
  });

  it("offers what the member may do there today", () => {
    const cad = { team: true, approver: false, author: false };
    const mentor = { team: true, approver: true, author: false };
    const nobody = { team: false, approver: false, author: false };
    const kinds = (state: CommentStatus, who: typeof cad, onItBy: string | null = null) => meetingButtons({ state, onItBy }, who, who === mentor).map((b) => `${b.kind}>${b.to}`);
    expect(kinds("open", cad)).toEqual(["on_it>on_it", "done>to_check"]);
    expect(kinds("on_it", cad)).toEqual(["done>to_check"]);
    expect(kinds("to_check", cad)).toEqual([]);
    expect(kinds("open", mentor)).toEqual(["on_it>on_it", "done>done"]);
    expect(kinds("to_check", mentor)).toEqual(["send_back>open", "done>done"]);
    expect(kinds("to_check", mentor, "Noa")).toEqual(["send_back>on_it", "done>done"]);
    expect(kinds("done", mentor)).toEqual([]);
    expect(kinds("open", nobody)).toEqual([]);
    expect(meetingButtons({ state: "to_check", onItBy: null }, mentor, true)[0].note).toBe("must");
    expect(meetingButtons({ state: "to_check", onItBy: null }, mentor, false)[0].note).toBe("asked");
  });

  it("counts On it as open", () => {
    expect(tally([{ state: "done" }, { state: "on_it" }, { state: "open" }, { state: "to_check" }])).toEqual({ done: 1, open: 2, check: 1 });
  });
});
