// The team's own Onshape materials for 3D printed parts (Harel, 2026-12-14), made so the CAD
// weighs what the printed part weighs: PLA and PA-612 each at a High and a Low infill, Markforged
// (Onyx) and Nylon SLS. A part in one gets the plain base `material` (the same inventory item a
// "PLA" part gets) and its printer; `infill` shows as a small "High" / "Low" tag beside the
// material so whoever prints it knows which settings to use (read from the part's Onshape material
// at display time). Markforged and Nylon SLS have no tag: their base material already says it.
//
// `density`: the effective density in g/cm³, the printed part's mass ÷ its solid volume (walls and
// infill together), used as is by the design check's weights instead of solid density × a share.
// The same numbers as Onshape's "1690 Print Materials" library (category "3D Printed (1690)"),
// approved by Harel on 2026-12-14: change both together.
//
// Matching ignores case and takes "PA-612", "PA612" and "PA 612". Order matters only against
// PRINT_MATERIALS (autoSetup.ts), which lists these first: "Nylon SLS" is SLS, not the generic
// nylon → PA612 rule, and "Markforged" is Onyx though it doesn't say so.

export type Infill = "High" | "Low";

export type TeamPrintMaterial = {
  name: string; // the Onshape material's name, exactly
  match: RegExp;
  material: string; // base material: "PLA", "PA612", "Onyx", "SLS"
  machine: string; // machines.ts id, as DEFAULT_PROCESSES has for the base material
  infill?: Infill;
  density: number;
};

const PA612 = String.raw`pa[\s_-]*6[\s_-]*12`;

export const TEAM_PRINT_MATERIALS: TeamPrintMaterial[] = [
  { name: "PLA High", match: /\bpla[\s_-]*high\b/i, material: "PLA", machine: "3d-bambu", infill: "High", density: 1.0 },
  { name: "PLA Low", match: /\bpla[\s_-]*low\b/i, material: "PLA", machine: "3d-bambu", infill: "Low", density: 0.7 },
  { name: "PA-612 High", match: new RegExp(String.raw`\b${PA612}[\s_-]*high\b`, "i"), material: "PA612", machine: "3d-bambu", infill: "High", density: 0.83 },
  { name: "PA-612 Low", match: new RegExp(String.raw`\b${PA612}[\s_-]*low\b`, "i"), material: "PA612", machine: "3d-bambu", infill: "Low", density: 0.58 },
  { name: "Markforged", match: /\bmarkforged\b/i, material: "Onyx", machine: "3d-markforged", density: 0.8 },
  { name: "Nylon SLS", match: /\bnylon[\s_-]*sls\b/i, material: "SLS", machine: "3d-pcbway", density: 0.95 },
];

// The team print material a name is (Onshape's material, or a part's material typed from it).
export function teamPrintMaterial(...names: (string | null | undefined)[]): TeamPrintMaterial | undefined {
  for (const name of names) {
    const hit = name ? TEAM_PRINT_MATERIALS.find((m) => m.match.test(name)) : undefined;
    if (hit) return hit;
  }
  return undefined;
}

// The infill tag of a part's Onshape material, if it is one of the team's High / Low materials.
export const printInfill = (onshapeMaterial: string | null | undefined): Infill | undefined => teamPrintMaterial(onshapeMaterial)?.infill;

// A part's infill tag: its Onshape material's, while the part's own material is still that
// material's base (or unset). A member who changed the material to something else made the tag
// wrong, so it goes.
export function partInfill(onshapeMaterial: string | null | undefined, material: string | null | undefined): Infill | undefined {
  const team = teamPrintMaterial(onshapeMaterial);
  if (!team?.infill) return undefined;
  const own = material?.replace(new RegExp(PA612, "gi"), "PA612"); // "PA-612 Black" filament
  if (own && !new RegExp(`\\b${team.material}\\b`, "i").test(own) && !team.match.test(own)) return undefined;
  return team.infill;
}
