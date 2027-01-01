// Team 1690's machines, copied from FRCBOM (ref §4). Edit here; there is no settings UI.

export type MachineStage = "Process" | "PreProcess";

// The file a machine needs: the CAD export format, a drawing link (PDF), or nothing.
export type CadFormat = "STEP" | "STL" | "DXF" | "GLTF" | "PARASOLID" | "PDF" | "NONE";

// What kind of work the machine does; it names the part's statuses there (src/config/statuses.ts).
// A "factory" is a partner outside the team: parts sent there are tagged In factory.
export type MachineKind = "print" | "laser" | "machining" | "bending" | "countersink" | "factory";

export type MachineDef = {
  id: string;
  name: string;
  stage: MachineStage;
  kind: MachineKind;
  cadFormat: CadFormat;
  // What a cutting machine takes for an Onshape sheet metal part: its flat pattern.
  sheetFormat?: "DXF_FLAT" | "STEP_FLAT";
  // A partner factory with its own Factory Fab page: its parts take the factory statuses
  // (src/config/statuses.ts) and leave To Fab (Harel, 2026-11-04).
  factoryFab?: boolean;
  // Factory Fab packs its Released parts by itself, one pack per material (Harel, 2026-11-04).
  packsByMaterial?: boolean;
  // Its pack is a folder per part with the CAD file and the drawing as PDF, as the team's release
  // guide asks (Harel, 2026-12-25).
  packWithDrawings?: boolean;
};

export const MACHINES = [
  { id: "hadasas", kind: "factory", name: "Hadasa", stage: "Process", cadFormat: "STEP", sheetFormat: "STEP_FLAT" },
  { id: "laser", kind: "laser", name: "Laser", stage: "Process", cadFormat: "DXF", sheetFormat: "DXF_FLAT" },
  { id: "manual-mill", kind: "machining", name: "Manual Mill", stage: "Process", cadFormat: "PDF" },
  { id: "3d-pcbway", kind: "print", name: "3D Print - PCBway", stage: "Process", cadFormat: "STL", factoryFab: true },
  { id: "bending", kind: "bending", name: "Bending", stage: "Process", cadFormat: "PARASOLID" },
  { id: "countersunk", kind: "countersink", name: "Countersunk", stage: "Process", cadFormat: "PDF" },
  { id: "lathe", kind: "machining", name: "LATHE", stage: "Process", cadFormat: "PDF" },
  { id: "cnc", kind: "machining", name: "CNC", stage: "Process", cadFormat: "STEP", sheetFormat: "STEP_FLAT" },
  { id: "zivudim", kind: "factory", name: "Zivudim", stage: "Process", cadFormat: "PARASOLID", factoryFab: true, packsByMaterial: true },
  { id: "3d-bambu", kind: "print", name: "Bambu", stage: "Process", cadFormat: "STL" },
  { id: "3d-markforged", kind: "print", name: "3D Print - Markforged", stage: "Process", cadFormat: "STL" },
  { id: "3d-aran", kind: "print", name: "3D Print - ARAN", stage: "Process", cadFormat: "STL", factoryFab: true },
  { id: "beth-el", kind: "factory", name: "Beth El", stage: "Process", cadFormat: "PARASOLID", factoryFab: true, packWithDrawings: true },
] as const satisfies readonly MachineDef[];

export type MachineId = (typeof MACHINES)[number]["id"];

const byId = new Map<string, MachineDef>(MACHINES.map((m) => [m.id, m]));
const byName = new Map<string, MachineDef>(MACHINES.map((m) => [m.name.toLowerCase(), m]));
// Hadasa was "HadasaS" until 2026-11-04; Onshape properties may still say so.
byName.set("hadasas", byId.get("hadasas")!);
// The H2D was a machine of its own until 2027-01-01 (Harel): now it's one of the Bambu printers a batch
// is linked to. Onshape properties, and an undo of an older change, may still say it.
byId.set("3d-h2d", byId.get("3d-bambu")!);
byName.set("h2d", byId.get("3d-bambu")!);

export function getMachine(id: string): MachineDef | undefined {
  return byId.get(id);
}

// Parts with any of these machines are made outside the team (Zivudim, Hadasa, Beth El, ARAN,
// PCBway): their cards are tagged In factory.
export const isFactoryMachine = (id: string | null | undefined) => !!id && (getMachine(id)?.kind === "factory" || !!getMachine(id)?.factoryFab);

// The factories with a Factory Fab page. Hadasa is tagged In factory but is worked like an
// in-house machine: To Fab and the usual statuses (Harel, 2026-11-04).
export const FACTORY_FAB_MACHINES = MACHINES.filter((m): m is Extract<(typeof MACHINES)[number], { factoryFab: true }> => "factoryFab" in m && m.factoryFab);
export const packsByMaterial = (id: string | null | undefined) => !!id && !!getMachine(id)?.packsByMaterial;
export const isFactoryFabMachine = (id: string | null | undefined) => !!id && !!getMachine(id)?.factoryFab;

// The team's own 3D printers (Bambu, Markforged), each with a 3D Printing page; ARAN and
// PCBway print too but are factories (Harel, 2026-11-04).
export const PRINTERS = MACHINES.filter((m) => m.kind === "print" && !("factoryFab" in m && m.factoryFab));
export const isPrinter = (id: string | null | undefined) => !!id && getMachine(id)?.kind === "print" && !getMachine(id)?.factoryFab;

// The printers one 3D Printing page stands for: each batch there is linked to the one it prints on
// (`part_groups.printer`; Harel, 2027-01-01). A page with one printer has none to pick.
const BATCH_PRINTERS: Record<string, readonly { id: string; name: string }[]> = {
  "3d-bambu": [
    { id: "h2d", name: "H2D" },
    { id: "p2s", name: "P2S" },
    { id: "a1", name: "A1" },
    { id: "a1-mini", name: "A1 mini" },
  ],
};
export const batchPrinters = (machine: string | null | undefined) => (machine && BATCH_PRINTERS[machine]) || [];
// The printers a batch's print build can be for: the Markforged too, the only one of its kind, so nobody picks it.
export const MARK_TWO_ID = "mark-two";
export const buildPrinters = (machine: string | null | undefined) => (machine === "3d-markforged" ? [{ id: MARK_TWO_ID, name: "Mark Two" }] : batchPrinters(machine));

// The pages a part's work is on besides Shop Fab: a factory's (Factory Fab) or a printer's (3D
// Printing). Which one follows the process the part is at now (areaOf in src/lib/status.ts).
export type FabArea = "factory" | "print";
export const areaOfMachine = (id: string | null | undefined): FabArea | null => (isFactoryFabMachine(id) ? "factory" : isPrinter(id) ? "print" : null);

// Process 1 may be "COTS": the part is bought (COTS page, Order List), then QA, then its added
// processes in the shop (Harel, 2026-11-20). Not a machine: no To Fab, no files.
export const COTS_PROCESS = "cots";
export const isMachineOrCots = (id: string) => id === COTS_PROCESS || byId.has(id);
export const machineName = (id: string) => (id === COTS_PROCESS ? "COTS" : (getMachine(id)?.name ?? id));

// Onshape custom properties hold the machine's display name; match it case-insensitively.
export function findMachineByName(name: string): MachineDef | undefined {
  return byName.get(name.trim().toLowerCase());
}

// The machines Shop Fab works: everything that has no page of its own.
export const SHOP_MACHINES = MACHINES.filter((m) => !areaOfMachine(m.id));
