import { describe, expect, it } from "vitest";
import { HEBREW } from "@/config/hebrew";
import { PUSH_KIND_INFO } from "@/config/push";
import { createTranslator, stripIsolates } from "@/lib/hebrew/translate";
import { arrivedMessage, commentsMessage, fabChangedMessage, failedMessage, issueMessage, joinMessage, lateMessage, lendMessage, onshapeMessage, orderMessage, qaMessage } from "./messages";

const t = createTranslator(HEBREW);
const he = (s: string) => {
  const out = t(s);
  return out == null ? null : stripIsolates(out);
};

describe("Web Push messages", () => {
  it("says what happened and opens the right page", () => {
    expect(qaMessage("r1", ["Side plate"])).toEqual({ title: "QA waiting", body: "Side plate is ready for QA", url: "/robots/r1", tag: "qa:r1" });
    expect(qaMessage("r1", ["a", "b"]).body).toBe("2 parts are ready for QA");
    expect(qaMessage("r1", ["a"], "s1").tag).toBe("qa:r1:s1");
    expect(failedMessage({ id: "p1", name: "Side plate", robotId: "r1", systemId: "s1" }, 2, 8, "hole too small")).toEqual({ title: "Your part failed QA", body: "Side plate: 2 of 8 failed: hole too small", url: "/robots/r1/systems/s1#part-p1", tag: "failed:p1" });
    expect(arrivedMessage("r1", "s1", "Intake", ["Bearing"])).toMatchObject({ body: "Bearing arrived for Intake", url: "/robots/r1/systems/s1" });
    expect(commentsMessage("r1", "s1", "Intake", 3)).toMatchObject({ body: "3 comments on Intake are waiting for approval", url: "/robots/r1/cad-review?system=s1" });
    expect(commentsMessage("r1", null, "Robot A", 1)).toMatchObject({ body: "A comment on Robot A is waiting for approval", url: "/robots/r1/cad-review" });
    expect(lendMessage({ id: "l1", team: "5654", direction: "out" }, 1).body).toBe("5654 was due to return our parts yesterday");
    expect(lendMessage({ id: "l1", team: "5654", direction: "in" }, 4)).toMatchObject({ body: "Parts borrowed from 5654 were due back 4 days ago", url: "/inventory/lending" });
    expect(issueMessage({ id: "i1", robotId: "r1", kind: "broke" }, "new", "Side plate")).toEqual({ title: "Something broke", body: "Side plate broke", url: "/robots/r1/issues?open=i1", tag: "issue:i1" });
    expect(onshapeMessage(90, 1000)).toMatchObject({ body: "The team has used 90% of the year's Onshape calls (1000 left)", url: "/profile" });
    expect(joinMessage("Noa Levi", 1)).toEqual({ title: "Join requests", body: "Noa Levi asked to join", url: "/members", tag: "join" });
    expect(joinMessage("Noa Levi", 3).body).toBe("3 people are waiting to join. Newest: Noa Levi");
    expect(joinMessage(null, 1).body).toBe("Someone asked to join");
    expect(fabChangedMessage("r1", ["Side plate"])).toEqual({ title: "A part you're making changed", body: "Side plate changed in CAD. Check it before you go on", url: "/robots/r1/fab?mine=1", tag: "changed:r1" });
    expect(fabChangedMessage("r1", ["a", "b"]).body).toBe("2 parts you're making changed in CAD");
    expect(orderMessage(["Bearing"])).toEqual({ title: "Parts to order", body: "Bearing was released to order", url: "/cots/released", tag: "order" });
    expect(orderMessage(["a", "b", "c"]).body).toBe("3 parts were released to order");
    expect(lateMessage(["Bearing"])).toEqual({ title: "Orders late", body: "Bearing is past its delivery date", url: "/cots/order-list", tag: "late" });
    expect(lateMessage(["a", "b"]).body).toBe("2 parts are past their delivery date");
  });

  it("has every sentence in Hebrew, names kept", () => {
    const all = [
      qaMessage("r", ["Side plate"]),
      qaMessage("r", ["a", "b"]),
      failedMessage({ id: "p", name: "Side plate", robotId: "r", systemId: null }, 2, 8, ""),
      failedMessage({ id: "p", name: "Side plate", robotId: "r", systemId: null }, 2, 8, "hole too small"),
      arrivedMessage("r", "s", "Intake", ["Bearing"]),
      arrivedMessage("r", "s", "Intake", ["a", "b"]),
      commentsMessage("r", null, "Intake", 1),
      commentsMessage("r", null, "Intake", 2),
      lendMessage({ id: "l", team: "5654", direction: "out" }, 1),
      lendMessage({ id: "l", team: "5654", direction: "out" }, 2),
      lendMessage({ id: "l", team: "5654", direction: "in" }, 1),
      lendMessage({ id: "l", team: "5654", direction: "in" }, 2),
      onshapeMessage(75, 2500),
      joinMessage("Noa Levi", 1),
      joinMessage("Noa Levi", 3),
      joinMessage(null, 1),
      joinMessage(null, 3),
      issueMessage({ id: "i", robotId: "r", kind: "broke" }, "new", "Side plate"),
      issueMessage({ id: "i", robotId: "r", kind: "change" }, "new", "Side plate"),
      issueMessage({ id: "i", robotId: "r", kind: "broke" }, "given", "Side plate"),
      fabChangedMessage("r", ["Side plate"]),
      fabChangedMessage("r", ["a", "b"]),
      orderMessage(["Bearing"]),
      orderMessage(["a", "b"]),
      lateMessage(["Bearing"]),
      lateMessage(["a", "b"]),
    ];
    for (const m of all) {
      expect(he(m.title), m.title).not.toBeNull();
      expect(he(m.body), m.body).not.toBeNull();
    }
    expect(he("Side plate is ready for QA")).toBe("Side plate מוכן ל-QA");
    expect(he("The team has used 75% of the year's Onshape calls (2,500 left)")).toContain("75%");
    expect(he("Noa Levi asked to join")).toContain("Noa Levi");
    expect(he("3 people are waiting to join. Newest: Noa Levi")).toContain("Noa Levi");
    for (const info of Object.values(PUSH_KIND_INFO)) {
      expect(he(info.label), info.label).not.toBeNull();
      expect(he(info.detail), info.detail).not.toBeNull();
    }
  });
});
