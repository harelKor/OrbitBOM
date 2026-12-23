// Fabrication drawing rules (plan/auto-drawings.md). Only taps and fits are noted on a drawing.

// A hole matches a size when its diameter is within this many mm.
export const HOLE_MATCH_MM = 0.05;

// Tap drill diameters noted as a tap.
export const TAPS = [{ drillMm: 4.2, note: "M5 tapped" }];
// A shaft's or standoff's bore of one of these is tapped too: the team draws it Ø4, Ø4.2 or Ø4.32
// (all of 1690-26-400; Harel, 2026-12-23). Said "both ends" on a part longer than SHORT_TAPPED;
// a short one is tapped right through.
export const SHAFT_TAPS = [4, 4.2, 4.32].map((drillMm) => ({ drillMm, note: "M5 tapped" }));
export const SHORT_TAPPED = 15;
// The length of a shaft or a standoff carries this tolerance; nothing else gets one by itself
// (Harel, 2026-12-23).
export const LENGTH_TOL: [number, number] = [0.1, -0.1];

// Screws a hole can be noted as tapped for in the drawing editor.
export const SCREWS = ["M4", "M5", "M6"] as const;

// Bearing bores that get a fit note.
export const BEARINGS = [
  { boreMm: 28.7, name: "1/2IN HEX Bearing" },
  { boreMm: 22.35, name: "3/8IN HEX Bearing" },
  { boreMm: 16.1, name: "8x16x5 Radial Bearing" },
  { boreMm: 27.1, name: "20x27x4 Radial Bearing" },
];

// The shop's endmills, for a drawing's "Max tool" note: the biggest one not wider than the
// tightest inner corner's diameter.
export const TOOLS = [
  { label: "1/8in", mm: 3.175 },
  { label: "3mm", mm: 3 },
  { label: "4mm", mm: 4 },
  { label: "5mm", mm: 5 },
  { label: "6mm", mm: 6 },
];

export const FITS = ["light press", "heavy press", "slip", "precise slip"] as const;
export type Fit = (typeof FITS)[number];
export const DEFAULT_FIT: Fit = "light press";
// Round tubes through a plate: 0.1 mm over is a precise slip, 0.2 a slip (Harel, 2026-12-23).
export const TUBE_FITS: { boreMm: number; name: string; fit: Fit }[] = [20, 25].flatMap((od) => [
  { boreMm: od + 0.1, name: `${od}mm tube`, fit: "precise slip" as const },
  { boreMm: od + 0.2, name: `${od}mm tube`, fit: "slip" as const },
]);
// Every hole size that gets a fit note by itself.
export const FIT_BORES: { boreMm: number; name: string; fit: Fit }[] = [...BEARINGS.map((b) => ({ ...b, fit: DEFAULT_FIT })), ...TUBE_FITS];

// Ink on the sheet, in grayscale (it prints on any printer). The part's own lines are a dark grey
// so the dimension and note arrows, in solid black and drawn heavier, stand out from them.
export const INK = {
  part: "#4d4d4d", // visible edges
  center: "#808080", // centre marks and chain lines
  annotation: "#000", // dimension, extension and leader lines, arrowheads and their text
  annotationWidth: 0.35, // mm, dimension and leader lines (ISO thin is 0.25)
  arrowLength: 4, // mm
  arrowHalfWidth: 1.1, // mm, half the arrowhead's base
};
