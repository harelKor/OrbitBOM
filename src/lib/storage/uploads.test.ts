import { describe, expect, it } from "vitest";
import { isUploadKey, RELOAD_TO_UPLOAD, startSize, strayUploads, STRAY_AFTER_MS, uploadSizeProblem } from "./uploads";

const id = "0f8e3c2a-1b2c-4d5e-8f90-123456789abc";

describe("browser uploads", () => {
  it("start at a whole number of bytes, no more than their kind allows", () => {
    expect(startSize(300_000, 3 * 2 ** 20)).toEqual({ bytes: 300_000 });
    expect(startSize(0, 10)).toEqual({ bytes: 0 });
    expect(startSize(4 * 2 ** 20, 3 * 2 ** 20)).toEqual({ error: "That photo is too big (at most 3 MB)." });
    expect(startSize(13 * 2 ** 20, 12 * 2 ** 20, "picture")).toEqual({ error: "That picture is too big (at most 12 MB)." });
    for (const odd of [undefined, null, -5, NaN, 1.5, "9", Infinity]) expect(startSize(odd, 10)).toEqual({ error: RELOAD_TO_UPLOAD });
  });

  it("are kept only at most the size of their kind and the size they started at", () => {
    expect(uploadSizeProblem(100, 1000, 100)).toBeNull();
    expect(uploadSizeProblem(90, 1000, 100)).toBeNull();
    expect(uploadSizeProblem(101, 1000, 100)).toBe("started");
    expect(uploadSizeProblem(1001, 1000, 2000)).toBe("kind");
    // Started on a server since restarted: the kind's limit still holds.
    expect(uploadSizeProblem(900, 1000, null)).toBeNull();
    expect(uploadSizeProblem(1001, 1000, null)).toBe("kind");
  });

  it("are known by the shapes of their keys only", () => {
    expect(isUploadKey(`parts/${id}/gcode/1a2b3c4d-My_Part.gcode`)).toBe(true);
    expect(isUploadKey(`groups/${id}/image/1a2b3c4d-plate.png`)).toBe(true);
    expect(isUploadKey(`inventory/photos/${id}.jpg`)).toBe(true);
    expect(isUploadKey(`issues/photos/${id}.jpg`)).toBe(true);
    expect(isUploadKey(`qa/photos/${id}.jpg`)).toBe(true);
    expect(isUploadKey(`prototypes/photos/${id}.jpg`)).toBe(true);
    expect(isUploadKey(`map/zones/${id}.webp`)).toBe(true);
    // The server's own files under the same folders.
    expect(isUploadKey(`parts/${id}/drawing/onshape-abc-123.pdf`)).toBe(false);
    expect(isUploadKey(`inventory/${id}/0123456789ab.jpg`)).toBe(false);
    expect(isUploadKey(`parts/${id}/other/1a2b3c4d-x.bin`)).toBe(false);
    expect(isUploadKey(`exports/${id}/rev.step`)).toBe(false);
    expect(isUploadKey(`map/zones/${id}.png`)).toBe(false);
  });

  it("left unfinished are swept after a day when no row holds them", () => {
    const now = Date.parse("2026-12-30T06:00:00Z");
    const at = (ms: number) => new Date(now - ms);
    const listed = [
      { key: `inventory/photos/${id}.jpg`, modified: at(STRAY_AFTER_MS + 1) },
      { key: `issues/photos/${id}.jpg`, modified: at(STRAY_AFTER_MS + 1) },
      { key: `map/zones/${id}.jpg`, modified: at(STRAY_AFTER_MS - 1000) },
      { key: `parts/${id}/drawing/onshape-abc-123.pdf`, modified: at(10 * STRAY_AFTER_MS) },
    ];
    expect(strayUploads(listed, new Set([`issues/photos/${id}.jpg`]), now)).toEqual([`inventory/photos/${id}.jpg`]);
  });
});
