import { describe, expect, it } from "vitest";
import { HEBREW } from "@/config/hebrew";
import { SHOP_MACHINES } from "@/config/machines";
import { PUSH_KIND_INFO } from "@/config/push";
import { createTranslator, stripIsolates } from "@/lib/hebrew/translate";
import { arrivedMessage, batchMessage, commentGivenMessage, commentsMessage, fabChangedMessage, failedMessage, issueMessage, joinMessage, lateMessage, lendMessage, machinesMessage, onshapeMessage, orderMessage, qaMessage } from "./messages";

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
    expect(commentGivenMessage({ id: "c1", robotId: "r1", systemId: "s1", body: "Move this hole\n5 mm" }, "Side plate")).toMatchObject({ title: "A comment for you", body: "Side plate: Move this hole 5 mm", url: "/robots/r1/cad-review?system=s1" });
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

  it("tells a member of the batches they got", () => {
    expect(batchMessage("r1", [{ id: "g1", machine: "laser", parts: 4 }])).toEqual({ title: "You got a batch", body: "4 parts for the laser", url: "/robots/r1/fab?batch=g1", tag: "batch:g1" });
    expect(batchMessage("r1", [{ id: "g2", machine: "laser", parts: 1 }, { id: "g1", machine: "cnc", parts: 2 }])).toEqual({ title: "You got 2 batches", body: "1 part for the laser\n2 parts for the CNC", url: "/robots/r1/fab?mine=1", tag: "batch:g1" });
  });

  it("counts the evening's parts by machine, naming the robots only when there are several", () => {
    const at = (robotId: string, machine: string, parts: number) => ({ robotId, robot: `Robot ${robotId}`, machine, parts });
    expect(machinesMessage([at("A", "cnc", 2), at("A", "laser", 6)])).toEqual({ title: "Parts for your machines", body: "6 parts for the laser\n2 parts for the CNC", url: "/robots/A/fab?mine=1", tag: "machines" });
    expect(machinesMessage([at("A", "laser", 1), at("B", "laser", 6)])).toMatchObject({ body: "Robot B: 6 parts for the laser\nRobot A: 1 part for the laser", url: "/robots/B/fab?mine=1" });
  });

  it("says every machine's line in Hebrew", () => {
    for (const { id: machine } of SHOP_MACHINES)
      for (const parts of [1, 6])
        for (const robots of [["Robot A"], ["Robot A", "Robot B"]]) {
          const { body } = machinesMessage(robots.map((robot) => ({ robotId: robot, robot, machine, parts })));
          for (const line of body.split("\n")) expect(he(line), line).toMatch(/[\u0590-\u05ff]/);
        }
    expect(he("You got 2 batches")).toBe("קיבלת 2 קבוצות");
    expect(he("6 parts for the laser")).toBe("6 חלקים בשביל הלייזר");
    expect(he("Robot A: 1 part for Hadasa")).toBe("Robot A: חלק אחד בשביל Hadasa");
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
      batchMessage("r", [{ id: "g", machine: "laser", parts: 4 }]),
      machinesMessage([{ robotId: "r", robot: "Robot A", machine: "laser", parts: 6 }]),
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
