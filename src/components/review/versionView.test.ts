import { describe, expect, it } from "vitest";
import { versionLoad, type Answer, type VersionPick } from "./versionView";

const pick = (key: string): VersionPick => ({ key, label: key, at: null, entries: [{ owner: "s1", ref: { wvm: "v", wvmid: `${key}1` } }, { owner: "s2", ref: { wvm: "v", wvmid: `${key}2` } }] });
const t = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const ready = (key: string): Answer => ({ state: "ready", model: { studios: [`${key}.glb`], keys: [`${key}.glb`], placements: [{ s: 0, k: "d:e:p", t, g: 0 }], groups: [{ systemIds: ["s1"], name: "Shooter" }], names: { "d:e:p": "Plate" } } as never });
const missing: Answer = { state: "missing", why: "plan", entry: 1 };
const failed: Answer = { state: "error", error: "no" };
const side = (key: string, answer: Answer) => ({ pick: pick(key), answer });

describe("versionLoad", () => {
  it("draws a visited version whose version before wasn't kept, and says what to build", () => {
    const r = versionLoad("visit", side("V3", ready("V3")), side("V2", missing));
    expect(r).toMatchObject({ state: "ready", older: [], noOlder: { pick: { key: "V2" }, entry: { owner: "s2" } } });
    expect(versionLoad("visit", side("V3", ready("V3")), side("V2", failed))).toMatchObject({ state: "ready", noOlder: { entry: null } });
  });

  it("has both when both are kept, and no older one for the first version", () => {
    expect(versionLoad("visit", side("V3", ready("V3")), side("V2", ready("V2")))).toMatchObject({ state: "ready", newer: [0], older: [1], noOlder: null });
    expect(versionLoad("visit", side("V1", ready("V1")), null)).toMatchObject({ state: "ready", older: [], noOlder: null });
  });

  it("needs both to compare, and the version itself to visit", () => {
    expect(versionLoad("compare", side("V3", ready("V3")), side("V2", missing))).toMatchObject({ state: "missing", pick: { key: "V2" }, entry: { owner: "s2" } });
    expect(versionLoad("compare", side("V3", ready("V3")), side("V2", failed))).toEqual({ state: "error", error: "no" });
    expect(versionLoad("visit", side("V3", missing), side("V2", ready("V2")))).toMatchObject({ state: "missing", pick: { key: "V3" } });
  });
});
