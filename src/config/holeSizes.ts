import { BEARINGS, HOLE_MATCH_MM, SHAFT_TAPS, TUBE_FITS } from "./drawings";

// The team's round hole sizes, in mm: what the extension in Onshape says about a picked hole, and what Check
// holes looks for (plan/onshape-extension.md). Screws, inserts and the motor neck are from the team's sizes poster
// (cad.md in the team's folder); bearings and tubes are the drawings' own list. Edit here.
export type HoleSize = { mm: number; what: string };

const SCREW_HOLES: HoleSize[] = [
  { mm: 2.5, what: "M3 tapped" },
  { mm: 3.2, what: "M3 clearance" },
  { mm: 3.3, what: "M4 tapped" },
  { mm: 4.2, what: "M5 tapped, or M4 clearance" },
  { mm: 5, what: "M6 tapped" },
  { mm: 5.2, what: "M5 clearance, or a rivet" },
  { mm: 5.6, what: "printed tube plug" },
  { mm: 6.2, what: "M6 clearance, or an M4 insert" },
  { mm: 7.2, what: "M5 insert" },
  { mm: 9.2, what: "M6 insert" },
];
const MOTOR_NECKS: HoleSize[] = [{ mm: 19.3, what: "Falcon / Kraken motor neck" }];

export const HOLE_SIZES: HoleSize[] = [
  ...SCREW_HOLES,
  ...SHAFT_TAPS.filter((t) => t.drillMm !== 4.2).map((t) => ({ mm: t.drillMm, what: `${t.note}, in a shaft` })),
  ...MOTOR_NECKS,
  ...BEARINGS.map((b) => ({ mm: b.boreMm, what: b.name })),
  ...TUBE_FITS.map((t) => ({ mm: t.boreMm, what: `${t.name}, ${t.fit}` })),
].sort((a, b) => a.mm - b.mm);

// A hole this close to one of the sizes, but not at it, was probably meant to be it. Farther, it's a hole of its
// own (a lightening hole) and nothing is said.
export const NEARLY_MM = 0.35;
export { HOLE_MATCH_MM };
