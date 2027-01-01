// What a printer's ready plates need to know (Harel, 2027-01-01; plan/print-builds.md): each printer's bed, and
// Bambu Studio's own profiles by name. Only names and the few settings of ours are written into a project:
// Bambu Studio fills in the rest from the profiles it has (its PresetBundle::load_config_file_config).

export type Bed = {
  w: number; // mm
  d: number;
  h: number; // tallest part
  from?: [number, number]; // the part of the bed every nozzle reaches, when that isn't all of it: [x from, x to]
};
export type BambuPrinter = {
  name: string;
  preset: string;
  bed: Bed;
  process: string;
  strong?: boolean; // its library has no Strength profile: its two differences are written in (STRONG)
  filaments: Record<string, string>; // base material → filament profile; one it lacks isn't printed on it
};

const common = (p: string) => ({ PLA: `Bambu PLA Basic @BBL ${p}`, PETG: `Bambu PETG HF @BBL ${p}`, TPU: `Bambu TPU 95A HF @BBL ${p}` });
// The ids are `batchPrinters`' (config/machines.ts). Profiles as in Bambu Studio 2.5, 0.4 mm nozzle.
export const BAMBU_PRINTERS: Record<string, BambuPrinter> = {
  h2d: {
    name: "H2D",
    preset: "Bambu Lab H2D 0.4 nozzle",
    // Each nozzle misses 25 mm at one side.
    bed: { w: 350, d: 320, h: 320, from: [25, 325] },
    process: "0.20mm Standard @BBL H2D",
    strong: true,
    filaments: { PLA: "Bambu PLA Basic @BBL H2D", PETG: "Bambu PETG HF @BBL H2D 0.4 nozzle", TPU: "Bambu TPU 95A HF @BBL H2D 0.4 nozzle", ABS: "Bambu ABS @BBL H2D", ASA: "Bambu ASA @BBL H2D 0.4 nozzle", PA612: "Fiberon PA612-CF @BBL H2D" },
  },
  p2s: {
    name: "P2S",
    preset: "Bambu Lab P2S 0.4 nozzle",
    bed: { w: 256, d: 256, h: 256 },
    process: "0.20mm Standard @BBL P2S",
    strong: true,
    filaments: { ...common("P2S"), PETG: "Bambu PETG HF @BBL P2S 0.4 nozzle", ABS: "Bambu ABS @BBL P2S", ASA: "Bambu ASA @BBL P2S 0.4 nozzle" },
  },
  a1: { name: "A1", preset: "Bambu Lab A1 0.4 nozzle", bed: { w: 256, d: 256, h: 256 }, process: "0.20mm Strength @BBL A1", filaments: common("A1") },
  "a1-mini": { name: "A1 mini", preset: "Bambu Lab A1 mini 0.4 nozzle", bed: { w: 180, d: 180, h: 180 }, process: "0.20mm Strength @BBL A1M", filaments: common("A1M") },
};

// The Markforged is a Mark Two (Harel, 2027-01-01).
export const MARK_TWO: Bed = { w: 320, d: 132, h: 154 };

// The team's print settings: at least the Strength profile, tree (auto) supports always.
export const STRONG = { wall_loops: "6", sparse_infill_density: "25%", skeleton_infill_density: "25%", skin_infill_density: "25%" };
// A "High" part's infill (config/printMaterials.ts); Low and untagged parts keep the profile's 25%.
export const HIGH_INFILL = "60%";

export const PLATE_GAP = 6; // mm between two parts, room for a brim or a tree's foot
export const PLATE_MARGIN = 5;
// Faces flatter than this need support: how much of a face's normal points down. Bambu's own 30° from
// flat, and the team's 45° on the Markforged.
export const OVERHANG = { bambu: Math.cos(Math.PI / 6), markforged: Math.SQRT1_2 };

// Printed pulleys: in a plate that reaches Eiger as one part, taking the supports out of them would
// take everyone's, so they get plates of their own.
export const isPulley = (name: string) => /pulley|\bhtd|\bgt2\b/i.test(name);
