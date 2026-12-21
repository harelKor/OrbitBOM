// What Suggest setup picks for a part's processes. Keys are a word in the material's inventory
// item ("PLA" in "Bambu PLA – Black filament") or, failing that, its inventory category id; values
// are machine ids from machines.ts. Edit here; there is no settings UI.
// The part's shape decides first (src/lib/review/rules.ts): 3D printed parts, pocketed plates
// (CNC), hex shafts (LATHE, from 1/2" or 3/8" hex stock; never COTS: Harel, 2026-12-21), rods, spacers and other turned parts
// (LATHE), and solid metal blocks (CNC). Suggest no longer copies what other parts of the same
// material got (Harel, 2026-11-06).

import { TEAM_PRINT_MATERIALS } from "./printMaterials";

// process2: the first process added after Process 1.
export type ProcessSet = { process1?: string; process2?: string };

export const DEFAULT_PROCESSES: Record<string, ProcessSet> = {
  "aluminum-plates": { process1: "cnc" },
  polycarbonate: { process1: "laser" },
  "wood-composites": { process1: "laser" },
  "square-tubes": { process1: "laser" },
  PLA: { process1: "3d-bambu" },
  PA612: { process1: "3d-bambu" },
  Onyx: { process1: "3d-markforged" },
  SLS: { process1: "3d-pcbway" },
};

// Machines Suggest setup picks from the part's shape.
export const SHAPE_MACHINES = {
  pocketedPlate: "cnc",
  hexShaft: "lathe", // was the Manual Mill; shafts are lathed (Harel, 2026-12-21)
  turned: "lathe", // rods, pins, spacers, bushings, turned hex ends, other round metal parts
  block: "cnc", // other solid metal parts
};

// 3D printing materials, by Onshape's material name: the part is printed on `machine` and nothing
// else (no pre-process, no second process). Suggest gives it the plain `material` ("PLA"), not a
// filament item such as "Bambu Lab PLA Black" (Harel, 2026-11-01). First match wins: the team's
// own print materials (printMaterials.ts) come first, so "Nylon SLS" isn't caught by /nylon/.
export const PRINT_MATERIALS: { match: RegExp; material: string; machine: string }[] = [
  ...TEAM_PRINT_MATERIALS.map(({ match, material, machine }) => ({ match, material, machine })),
  { match: /\bonyx\b/i, material: "Onyx", machine: "3d-markforged" },
  { match: /\bpla\b/i, material: "PLA", machine: "3d-bambu" },
  { match: /\btpu\b/i, material: "TPU", machine: "3d-bambu" },
  { match: /\bpetg\b/i, material: "PETG", machine: "3d-bambu" },
  { match: /\babs\b/i, material: "ABS", machine: "3d-bambu" },
  { match: /\basa\b/i, material: "ASA", machine: "3d-bambu" },
  { match: /\bpa[\s-]?6?12\b|nylon/i, material: "PA612", machine: "3d-bambu" },
];

// Spacers are printed (Harel, 2026-11-18: a hex-bore "HEX Spacer" was suggested as a cut of the
// carbon 16x1 tube). A round part with no metal or tube material in Onshape is a printed spacer,
// not stock tube, when its bore isn't round (hex), its name says so, or it's at most
// `maxLengthPerOd` times as long as it is wide. Printed in `material` (one of PRINT_MATERIALS).
export const PRINTED_SPACER = {
  name: /\b(spacers?|standoffs?|bushings?|collars?)\b/i,
  maxLengthPerOd: 2,
  material: "PLA",
};

// How close a part's measured thickness must be to a plate's, in mm (the closest plate wins).
export const PLATE_TOLERANCE_MM = 0.25;
// How close a tube's outside size must be to an item's, and its wall, in mm.
export const TUBE_TOLERANCE_MM = 1; // an inch tube (25.4×50.8) matches the 25×50 the shop stocks
export const WALL_TOLERANCE_MM = 0.3;

// The process a bent plate (Onshape sheet metal, or a bent thin wall) gets after it is cut.
export const BENDING_MACHINE = "bending";

// Set on a part as soon as it comes from Onshape (Update BOM), when Onshape's material names one
// of these and the part has no processes yet (Harel, 2026-10-31): it's made in-house on that
// machine, from the filament item of that material when inventory has one. The team's own print
// materials (printMaterials.ts) are set up the same way, on their own printer (Harel, 2026-12-14).
export const IMPORT_BY_MATERIAL: { match: RegExp; material: string; process1: string }[] = [
  ...TEAM_PRINT_MATERIALS.map(({ match, material, machine }) => ({ match, material, process1: machine })),
  { match: /\bpla\b/i, material: "PLA", process1: "3d-bambu" },
];

export function importSetup(...materials: (string | null | undefined)[]) {
  return IMPORT_BY_MATERIAL.find((r) => materials.some((m) => m && r.match.test(m)));
}
