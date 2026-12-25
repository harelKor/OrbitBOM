import { describe, expect, it } from "vitest";
import { HEBREW } from "@/config/hebrew";
import { PUSH_KIND_INFO } from "@/config/push";
import { createTranslator, stripIsolates } from "@/lib/hebrew/translate";
import { arrivedMessage, backMessage, jobMessage, commentsMessage, lendMessage, onshapeMessage, qaMessage } from "./messages";

const t = createTranslator(HEBREW);
const he = (s: string) => {
  const out = t(s);
  return out == null ? null : stripIsolates(out);
};

describe("Web Push messages", () => {
  it("says what happened and opens the right page", () => {
    expect(qaMessage("r1", ["Side plate"])).toEqual({ title: "QA waiting", body: "Side plate is ready for QA", url: "/robots/r1", tag: "qa:r1" });
    expect(qaMessage("r1", ["a", "b"]).body).toBe("2 parts are ready for QA");
    expect(arrivedMessage("r1", "s1", "Intake", ["Bearing"])).toMatchObject({ body: "Bearing arrived for Intake", url: "/robots/r1/systems/s1" });
    expect(commentsMessage("r1", "s1", "Intake", 3)).toMatchObject({ body: "3 comments on Intake are waiting for approval", url: "/robots/r1/cad-review?system=s1" });
    expect(commentsMessage("r1", null, "Robot A", 1)).toMatchObject({ body: "A comment on Robot A is waiting for approval", url: "/robots/r1/cad-review" });
    expect(lendMessage({ id: "l1", team: "5654", direction: "out" }, 1).body).toBe("5654 was due to return our parts yesterday");
    expect(lendMessage({ id: "l1", team: "5654", direction: "in" }, 4)).toMatchObject({ body: "Parts borrowed from 5654 were due back 4 days ago", url: "/inventory/lending" });
    expect(onshapeMessage(90, 1000)).toMatchObject({ body: "The team has used 90% of the year's Onshape calls (1000 left)", url: "/profile" });
  });

  it("has every sentence in Hebrew, names kept", () => {
    const all = [
      jobMessage("r", "cnc", "g", "Plates 6 mm"),
      backMessage("r", ["Side plate"]),
      backMessage("r", ["a", "b"]),
      qaMessage("r", ["Side plate"]),
      qaMessage("r", ["a", "b"]),
      arrivedMessage("r", "s", "Intake", ["Bearing"]),
      arrivedMessage("r", "s", "Intake", ["a", "b"]),
      commentsMessage("r", null, "Intake", 1),
      commentsMessage("r", null, "Intake", 2),
      lendMessage({ id: "l", team: "5654", direction: "out" }, 1),
      lendMessage({ id: "l", team: "5654", direction: "out" }, 2),
      lendMessage({ id: "l", team: "5654", direction: "in" }, 1),
      lendMessage({ id: "l", team: "5654", direction: "in" }, 2),
      onshapeMessage(75, 2500),
    ];
    for (const m of all) {
      expect(he(m.title), m.title).not.toBeNull();
      expect(he(m.body), m.body).not.toBeNull();
    }
    expect(he("Side plate is ready for QA")).toBe("Side plate מוכן ל-QA");
    expect(he("The team has used 75% of the year's Onshape calls (2,500 left)")).toContain("75%");
    for (const info of Object.values(PUSH_KIND_INFO)) {
      expect(he(info.label), info.label).not.toBeNull();
      expect(he(info.detail), info.detail).not.toBeNull();
    }
  });
});
