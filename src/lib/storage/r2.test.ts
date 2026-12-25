import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { fileKey, isFileKey, objectUrl } from "./r2";

describe("stored file keys", () => {
  const prefix = "groups/6f1c1c9e-0000-4000-8000-000000000000/gcode";
  it("takes back the keys it makes", () => {
    for (const name of ["Part 1.gcode", "..", "חלק.stl", "a/b/../c.nc", ""]) expect(isFileKey(prefix, fileKey(prefix, name))).toBe(true);
  });
  it("refuses any other shape", () => {
    for (const rest of ["../../x", "1234abcd-x/../../../y", "1234abcd-x/y", "..", "", "file.gcode", "1234abcd-", "1234abcd-a\\..\\b"]) expect(isFileKey(prefix, `${prefix}/${rest}`)).toBe(false);
    expect(isFileKey(prefix, "parts/other/gcode/1234abcd-a.nc")).toBe(false);
  });
  it("never leaves the folder it names", () => {
    expect(objectUrl("https://r2.test/bucket", `${prefix}/1234abcd-a b.nc`).pathname).toBe(`/bucket/${prefix}/1234abcd-a%20b.nc`);
    expect(() => objectUrl("https://r2.test/bucket", `${prefix}/../../../x`)).toThrow();
    expect(() => objectUrl("https://r2.test/bucket", "a/./b")).toThrow();
  });
});
