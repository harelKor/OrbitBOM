import { describe, expect, it } from "vitest";
import { branchOf, branchVersions, idOf, newestOf, nextVersionName, sharedVersion } from "./branches";

// Main: V1 → V2; Robot B branched at V2: B1 → B2; Robot A went on: A3.
const v = (id: string, name: string, at: string, parent: string | null) => ({ id, name, createdAt: `2027-01-0${at}`, parent });
const versions = [
  v("v1", "V1", "1", null),
  v("v2", "V2", "2", "v1"),
  v("b1", "ROBOT B - V1", "3", "v2"),
  v("a3", "ROBOT A - V1", "4", "v2"),
  v("b2", "ROBOT B - V2", "5", "b1"),
];
const workspaces = [
  { id: "wA", name: "Robot A", parent: "a3" },
  { id: "wB", name: "Robot B", parent: "b2" },
];
const robotB = branchOf("robot_b", { wvm: "w", wvmid: "wB" })!;
const robotA = branchOf("robot_a", { wvm: "w", wvmid: "wA" })!;

describe("branchOf", () => {
  it("is only for Robot A and Robot B on a workspace link", () => {
    expect(robotB).toEqual({ wid: "wB", prefix: "ROBOT B - " });
    expect(branchOf("project", { wvm: "w", wvmid: "w1" })).toBeNull();
    expect(branchOf("robot_a", { wvm: "v", wvmid: "x" })).toBeNull();
    expect(branchOf("robot_a", null)).toBeNull();
  });
});

describe("branchVersions", () => {
  it("walks back from the branch's workspace: its own versions and the shared history", () => {
    const b = branchVersions(versions, workspaces, robotB);
    expect(b.mode).toBe("lineage");
    expect(b.versions.map((x) => x.id)).toEqual(["v1", "v2", "b1", "b2"]);
    expect(branchVersions(versions, workspaces, robotA).versions.map((x) => x.id)).toEqual(["v1", "v2", "a3"]);
  });

  it("the newest is the branch's own, not the document's", () => {
    expect(newestOf(versions)?.id).toBe("b2");
    expect(newestOf(branchVersions(versions, workspaces, robotA).versions)?.id).toBe("a3");
  });

  it("without the lineage, leaves out the other robot's versions by name", () => {
    const flat = versions.map((x) => ({ ...x, parent: null }));
    const a = branchVersions(flat, workspaces, robotA);
    expect(a.mode).toBe("names");
    expect(a.versions.map((x) => x.id)).toEqual(["v1", "v2", "a3"]);
    expect(branchVersions(versions, null, robotB).versions.map((x) => x.id)).toEqual(["v1", "v2", "b1", "b2"]);
  });

  it("leaves the list alone while the document has one workspace", () => {
    expect(branchVersions(versions, [{ id: "wB", name: "Main", parent: "b2" }], robotB)).toEqual({ versions, mode: "single" });
  });

  it("leaves the list alone for robots that aren't branched", () => {
    expect(branchVersions(versions, workspaces, null)).toEqual({ versions, mode: "all" });
  });
});

describe("sharedVersion", () => {
  it("knows the versions from before the split are both robots'", () => {
    expect(sharedVersion(versions, workspaces, robotB, "v2")).toBe(true);
    expect(sharedVersion(versions, workspaces, robotB, "v1")).toBe(true);
    expect(sharedVersion(versions, workspaces, robotB, "b1")).toBe(false);
    expect(sharedVersion(versions, workspaces, robotA, "a3")).toBe(false);
    expect(sharedVersion(versions, workspaces, robotA, "v2")).toBe(true);
  });

  it("goes by name without the lineage", () => {
    const flat = versions.map((x) => ({ ...x, parent: null }));
    expect(sharedVersion(flat, workspaces, robotB, "v2")).toBe(true);
    expect(sharedVersion(flat, workspaces, robotB, "b2")).toBe(false);
    expect(sharedVersion(versions, null, robotB, "v1")).toBe(true);
  });

  it("shares nothing while unsplit, off a branch, or for a version in no list", () => {
    expect(sharedVersion(versions, [{ id: "wB", name: "Main", parent: "b2" }], robotB, "v2")).toBe(false);
    expect(sharedVersion(versions, workspaces, null, "v2")).toBe(false);
    expect(sharedVersion(versions, workspaces, robotB, "gone")).toBe(false);
  });
});

describe("nextVersionName", () => {
  it("numbers each robot on its own, after its prefix", () => {
    const b = branchVersions(versions, workspaces, robotB).versions;
    expect(nextVersionName(b, robotB.prefix)).toBe("ROBOT B - V3");
    expect(nextVersionName(branchVersions(versions, workspaces, robotA).versions, robotA.prefix)).toBe("ROBOT A - V2");
    expect(nextVersionName([{ name: "ROBOT B - V7 BOM release" }], "ROBOT B - ")).toBe("ROBOT B - V8");
  });

  it("keeps plain V<n> without a prefix", () => {
    expect(nextVersionName(versions)).toBe("V3");
    expect(nextVersionName([])).toBe("V1");
  });
});

describe("idOf", () => {
  it("reads Onshape's parent in any of its shapes", () => {
    expect(idOf("abc")).toBe("abc");
    expect(idOf(["abc", "def"])).toBe("abc");
    expect(idOf({ id: "abc" })).toBe("abc");
    expect(idOf([{ id: "abc" }])).toBe("abc");
    expect(idOf(null)).toBeNull();
    expect(idOf([])).toBeNull();
  });
});
