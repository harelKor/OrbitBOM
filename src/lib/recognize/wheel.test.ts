import { describe, expect, it } from "vitest";
import { durometerOf, sizeFit, wheelFacts } from "./wheel";

const S = 256;
type Rgb = [number, number, number];
// Across the hexagon's three pairs of flats.
const FLATS = [10, 70, 130].map((d) => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)]);
const BENCH: Rgb = [150, 140, 128];
const HOLE: Rgb = [40, 40, 44];
// A flat wheel seen from above, or leaning (`squash` across): tyre, light hub, dark bore.
function draw({ tyre, hub = [215, 215, 220], bore = 0.25, hex = true, squash = 1 }: { tyre: Rgb; hub?: Rgb; bore?: number; hex?: boolean; squash?: number }) {
  const px = new Uint8ClampedArray(S * S * 4);
  const R = 104;
  const many = 3;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const sum = [0, 0, 0];
      let on = 0;
      for (let j = 0; j < many; j++)
        for (let i = 0; i < many; i++) {
          const u = x + (i + 0.5) / many - S / 2;
          const v = (y + (j + 0.5) / many - S / 2) / squash;
          const far = Math.sqrt(u * u + v * v);
          let flats = hex ? 0 : far;
          if (hex) for (const [c, s] of FLATS) flats = Math.max(flats, Math.abs(u * c + v * s));
          const c = far > R ? BENCH : flats < R * bore ? HOLE : far < R * 0.55 ? hub : tyre;
          if (far <= R) on++;
          for (let n = 0; n < 3; n++) sum[n] += c[n];
        }
      const p = (y * S + x) * 4;
      for (let n = 0; n < 3; n++) px[p + n] = sum[n] / (many * many);
      px[p + 3] = (on / (many * many)) * 255;
    }
  return px;
}

describe("wheelFacts", () => {
  it("measures a hex bore beside the wheel, flat on and leaning", () => {
    for (const squash of [1, 0.88]) {
      const f = wheelFacts(draw({ tyre: [40, 150, 60], squash }), S)!;
      expect(f.bore).toBe("hex");
      expect(f.ratio! / 0.25).toBeGreaterThan(0.9);
      expect(f.ratio! / 0.25).toBeLessThan(1.1);
      if (squash < 1) expect(Math.abs(f.tilt - 28)).toBeLessThan(8);
    }
  });
  it("a round bore or no bore is not measured", () => {
    expect(wheelFacts(draw({ tyre: [40, 150, 60], hex: false }), S)!.ratio).toBeNull();
    expect(wheelFacts(draw({ tyre: [40, 150, 60], bore: 0 }), S)!.ratio).toBeNull();
  });
  it("reads the rubber's colour, and leaves dark gray open", () => {
    const color = (tyre: Rgb) => wheelFacts(draw({ tyre }), S)!.color;
    expect(color([40, 150, 60])).toBe("green");
    expect(color([225, 105, 30])).toBe("orange");
    expect(color([30, 80, 190])).toBe("blue");
    expect(color([28, 28, 30])).toBe("black");
    expect(color([130, 130, 134])).toBe("gray");
    expect(color([78, 78, 80])).toBeNull();
  });
  it("takes the outline apart from the picture, and nothing without one", () => {
    const px = draw({ tyre: [30, 80, 190] });
    const mask = Float32Array.from({ length: S * S }, (_, i) => px[i * 4 + 3] / 255);
    for (let i = 3; i < px.length; i += 4) px[i] = 255;
    expect(wheelFacts(px, S, mask)!.color).toBe("blue");
    expect(wheelFacts(px, S, new Float32Array(S * S))).toBeNull();
  });
});

it("a 1/2 inch hex at a quarter of the wheel is a 2 inch one", () => {
  expect(sizeFit(0.25, '1/2" Hex', 2)).toBeCloseTo(1);
  expect(sizeFit(0.25, '1/2" Hex', 4)).toBe(0);
  expect(sizeFit(0.25, '1.125" Bearing', 4)).toBeNull();
});

it("hardness by colour only where the makers agree", () => {
  expect(durometerOf("Compliant", "green")).toBe("35A");
  expect(durometerOf("Stealth", "gray")).toBe("80A");
  expect(durometerOf("Compliant", "gray")).toBeNull();
  expect(durometerOf("Flex", "green")).toBeNull();
});
