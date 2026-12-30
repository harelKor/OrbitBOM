import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/onshape/client", () => ({ OnshapeError: class extends Error {} }));

it("asks Onshape for a fine STL, in radians and metres", async () => {
  const { exportPart } = await import("./export");
  const raw = vi.fn(async (path: string) => new Response(path));
  await exportPart({ raw } as never, "d/a/m/b/e/c", "JHD", "STL", Date.now() + 1000);
  const url = new URL(raw.mock.calls[0][0], "https://x");
  expect(url.pathname).toBe("/parts/d/a/m/b/e/c/partid/JHD/stl");
  expect((Number(url.searchParams.get("angleTolerance")) * 180) / Math.PI).toBeCloseTo(2.5, 1);
  expect(Number(url.searchParams.get("chordTolerance")) * 1000).toBeCloseTo(0.06, 5);
  expect(url.searchParams.get("units")).toBe("millimeter");
});
