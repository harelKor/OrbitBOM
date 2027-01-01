/**
 * Tutorial demo seed (plan/tutorials.md → Videos): fills the LOCAL database with a made-up but
 * realistic team so every page has something to record.
 *
 *   npm run tutorials:seed             wipe the demo rows and make them again
 *   npm run tutorials:seed -- --wipe   only wipe them
 *
 * Refuses to run unless DATABASE_URL points at this machine (scripts/tutorials/local.ts). Every
 * row it makes has an id starting with `de30de30-` (demoId), so a re-run deletes exactly its own
 * rows and leaves whatever else is in the local database alone. Run it before every recording.
 *
 * Rows are written directly (one transaction), not through the app's helpers: those need a
 * signed-in member, Next's request scope and sometimes Onshape. The status fields come from the
 * app's own applyStatus / computeStatus (src/lib/status.ts), so every part reads the status it is
 * meant to; the script checks that at the end. Pictures: the zones' wall pictures are SVGs written
 * to public/tutorials-demo/ (R2 is unset locally); items and parts have none, the UI shows the
 * category picture / an empty thumbnail.
 */
import { createHash } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../../src/db/schema";
import { applyStatus, computeStatus, partStatusLabel, type AddedProcess, type StatusInput } from "../../src/lib/status";
import { DEFAULT_CATEGORIES, BORES } from "../../src/config/inventory";
import { BASE_MATERIALS } from "../../src/config/materials";
import { circleOf, type MapPoint } from "../../src/lib/inventory/places";
import { pieceBase, pieceRatio, type PieceRow } from "../../src/lib/inventory/stock";
import { sandboxRobot } from "../../src/lib/model/sandbox";
import type { Shape } from "../../src/lib/review/shape";
import { DEMO_PREFIX, DEMO_ROBOT_ID, DEMO_ROBOT_NAME, demoId, localDatabaseUrl } from "./local";
import { pictureUrl, writePictures, type PictureSpot, type ZonePicture } from "./pictures";

const s = schema;
type Tx = Parameters<Parameters<ReturnType<typeof drizzle<typeof schema>>["transaction"]>[0]>[0];

const NOW = Date.now();
const DAY = 86_400_000;
const ago = (days: number, hours = 0) => new Date(NOW - days * DAY - hours * 3_600_000);
const inDays = (days: number) => new Date(NOW + days * DAY).toISOString().slice(0, 10);
const isDemo = (col: string) => sql.raw(`${col}::text LIKE '${DEMO_PREFIX}-%'`);

// ---------- Members (a few in every mode) ----------

type MemberDef = { key: string; name: string; team: "cad" | "build" | null; admin?: boolean; mentor?: boolean; system?: string; onshape?: boolean };
const MEMBERS: MemberDef[] = [
  { key: "noa", name: "Noa Levi", team: null, admin: true },
  { key: "yael", name: "Yael Cohen", team: "cad", system: "drivetrain", onshape: true },
  { key: "itai", name: "Itai Mizrahi", team: "cad", system: "shooter", onshape: true },
  { key: "dana", name: "Dana Friedman", team: "cad", mentor: true },
  { key: "omer", name: "Omer Shapiro", team: "build" },
  { key: "maya", name: "Maya Peretz", team: "build" },
  { key: "ariel", name: "Ariel Katz", team: null },
];
const memberId = (key: string) => demoId(`member:${key}`);
const memberName = (key: string) => MEMBERS.find((m) => m.key === key)!.name;

// ---------- Places (zones on the floor plan, spots on their pictures) ----------

type SpotDef = PictureSpot & { key: string; name: string; link?: string };
// `outline: null`: a zone not drawn on the floor plan yet. `drawn`: furniture on the picture
// that isn't pinned (Settings → Map tutorials pin it).
type ZoneDef = { key: string; name: string; outline: MapPoint[] | null; color: string; facing: number; picture: Omit<ZonePicture, "spots">; spots: SpotDef[]; drawn?: PictureSpot[] };
const box = (x0: number, y0: number, x1: number, y1: number): MapPoint[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

const ZONES: ZoneDef[] = [
  {
    key: "electronics",
    name: "Electronics wall",
    outline: [[280, 112], [338, 100], [348, 150], [290, 162]],
    color: "#38BDF8",
    facing: 0,
    picture: { file: "electronics-wall.svg", w: 1600, h: 1000, wall: "#cbd5e1" },
    spots: [
      { key: "elec-shelf-1", name: "Electronics shelf 1", kind: "shelf", x: 0.3, y: 0.3, w: 0.42, h: 0.18 },
      { key: "elec-shelf-2", name: "Electronics shelf 2", kind: "shelf", x: 0.3, y: 0.58, w: 0.42, h: 0.18 },
      { key: "sensor-bin", name: "Sensor bin", kind: "bin", x: 0.72, y: 0.42, w: 0.16, h: 0.14 },
      { key: "battery-shelf", name: "Battery shelf", kind: "shelf", x: 0.72, y: 0.7, w: 0.3, h: 0.16 },
    ],
  },
  {
    key: "hardware",
    name: "Hardware drawers",
    outline: [[296, 200], [356, 190], [366, 244], [306, 254]],
    color: "#F472B6",
    facing: 90,
    picture: { file: "hardware-drawers.svg", w: 1600, h: 1000, wall: "#e2e8f0" },
    spots: [
      { key: "drawer-gears", name: "Drawer 1 – gears & pulleys", kind: "drawer", x: 0.35, y: 0.22, w: 0.4, h: 0.1 },
      { key: "drawer-screws", name: "Drawer 2 – screws", kind: "drawer", x: 0.35, y: 0.35, w: 0.4, h: 0.1 },
      { key: "drawer-nuts", name: "Drawer 3 – nuts & rivets", kind: "drawer", x: 0.35, y: 0.48, w: 0.4, h: 0.1 },
      { key: "drawer-bearings", name: "Drawer 4 – bearings", kind: "drawer", x: 0.35, y: 0.61, w: 0.4, h: 0.1 },
      { key: "drawer-qa", name: "Drawer 5 – ready for QA", kind: "drawer", x: 0.35, y: 0.74, w: 0.4, h: 0.1 },
      { key: "tool-shelf", name: "Tool shelf", kind: "shelf", x: 0.76, y: 0.32, w: 0.34, h: 0.18 },
      { key: "glue-bin", name: "Glue & tape bin", kind: "bin", x: 0.76, y: 0.62, w: 0.18, h: 0.14 },
    ],
  },
  {
    key: "rawstock",
    name: "Raw stock rack",
    outline: [[398, 104], [440, 96], [452, 150], [410, 160]],
    color: "#A3E635",
    facing: 180,
    picture: { file: "raw-stock-rack.svg", w: 1600, h: 1000, wall: "#d6d3d1" },
    spots: [
      { key: "plate-rack", name: "Plate rack", kind: "shelf", x: 0.27, y: 0.4, w: 0.4, h: 0.3 },
      { key: "tube-rack", name: "Tube rack", kind: "shelf", x: 0.72, y: 0.3, w: 0.4, h: 0.16 },
      { key: "filament-shelf", name: "Filament shelf", kind: "shelf", x: 0.72, y: 0.58, w: 0.4, h: 0.16 },
      { key: "offcuts", name: "Offcuts bin", kind: "bin", x: 0.27, y: 0.74, w: 0.2, h: 0.14 },
    ],
  },
  {
    key: "build",
    name: "Build area",
    outline: circleOf(box(684, 418, 730, 462)),
    color: "#FBBF24",
    facing: 0,
    picture: { file: "build-area-360.svg", w: 3000, h: 1000, wall: "#e7e5e4", panorama: true, desks: [0.38, 0.45, 0.52, 0.59] },
    spots: [
      { key: "build-shelf", name: "Build shelf", kind: "shelf", x: 0.18, y: 0.42, w: 0.16, h: 0.2 },
      { key: "robot-cart", name: "Robot cart bin", kind: "bin", x: 0.27, y: 0.7, w: 0.08, h: 0.14 },
      { key: "spares-shelf", name: "Spares shelf", kind: "shelf", x: 0.7, y: 0.38, w: 0.16, h: 0.2 },
      { key: "door-hardware", name: "Door to the hardware drawers", kind: "zone", x: 0.9, y: 0.5, w: 0.06, h: 0.5, link: "hardware" },
    ],
    // A doorway with no door pinned yet (settings-map/4 makes it lead to the Machine room).
    drawn: [{ kind: "zone", x: 0.06, y: 0.5, w: 0.05, h: 0.5 }],
  },
  // Settings → Map tutorials: a zone with its picture but no outline on the floor plan ("· not
  // drawn", settings-map/5) and nothing pinned on its tool cabinet yet (settings-map/3).
  {
    key: "machine",
    name: "Machine room",
    outline: null,
    color: "#C084FC",
    facing: 270,
    picture: { file: "machine-room.svg", w: 1600, h: 1000, wall: "#d4d4d8" },
    spots: [],
    drawn: [
      { kind: "drawer", x: 0.3, y: 0.3, w: 0.34, h: 0.09 },
      { kind: "drawer", x: 0.3, y: 0.41, w: 0.34, h: 0.09 },
      { kind: "drawer", x: 0.3, y: 0.52, w: 0.34, h: 0.09 },
      { kind: "drawer", x: 0.3, y: 0.63, w: 0.34, h: 0.09 },
      { kind: "shelf", x: 0.72, y: 0.32, w: 0.34, h: 0.18 },
      { kind: "bin", x: 0.72, y: 0.66, w: 0.18, h: 0.14 },
    ],
  },
];
const placeId = (key: string) => demoId(`place:${key}`);

// ---------- Inventory items ----------

type ItemDef = {
  key: string;
  name: string;
  category: string;
  specs?: Record<string, string>;
  stock?: number;
  pieces?: PieceRow[];
  variants?: { cond: "New" | "Worn" | "Defective"; count: number; note?: string }[];
  place: string;
  price?: number;
  link?: string;
  need?: number;
  note?: string;
  season?: "2026" | "2027"; // its season tag (otherwise every 7th item is 2026)
  noCondition?: boolean; // no condition yet: the window's dashed Condition tag
  // Its history after it was received, oldest first (the received amount makes up the rest);
  // without it, an item of 4 or more gets one "used" move.
  moves?: { reason: "used" | "counted" | "received" | "returned"; delta: number; days: number; who?: string }[];
};
const HEX = '1/2" Hex';
const ITEMS: ItemDef[] = [
  // Raw Stock: the BOM's materials.
  { key: "al3", name: "6061-T6 3mm Plate", category: "aluminum-plates", specs: { material: "6061-T6", thickness: "3", size: "1250x2500" }, pieces: [{ size: "f12", count: 2 }, { size: "f6", count: 1 }], place: "plate-rack", price: 95, need: 3 },
  { key: "al5", name: "6061-T6 5mm Plate", category: "aluminum-plates", specs: { material: "6061-T6", thickness: "5", size: "1250x2500" }, pieces: [{ size: "f12", count: 1 }, { size: "f4", count: 1 }], place: "plate-rack", price: 150, need: 3, note: "Cut from the left side first" },
  // Named the way the BOM tutorials say it (materials, bulk-edit): the list's "6 mm" sheets.
  { key: "al6", name: "6 mm Aluminum 6061", category: "aluminum-plates", specs: { material: "6061-T6", thickness: "6", size: "1250x2500" }, pieces: [{ size: "f12", count: 1 }, { size: "f6", count: 1 }], place: "plate-rack", price: 170 },
  { key: "pc6", name: "6 mm Polycarbonate", category: "polycarbonate", specs: { thickness: "6", size: "1000x2000" }, pieces: [{ size: "f12", count: 1 }], place: "plate-rack", price: 90 },
  { key: "pc3", name: "3mm Polycarbonate Plate", category: "polycarbonate", specs: { thickness: "3", size: "1000x2000" }, pieces: [{ size: "f12", count: 1 }, { size: "f3", count: 2 }], place: "plate-rack", price: 60 },
  { key: "box4020", name: "Aluminum 40x20mm 2mm wall Box tube", category: "square-tubes", specs: { material: "6061-T6", size: "40x20", wall: "2" }, pieces: [{ size: "m2000", count: 3 }, { size: "m1000", count: 1 }, { size: "m600", count: 1 }, { size: "m450", count: 2 }], place: "tube-rack", price: 28, need: 6 },
  { key: "hexshaft", name: '1/2" Hex Shaft', category: "shafts", specs: { profile: HEX, length: "914" }, pieces: [{ size: "m914", count: 4 }, { size: "m300", count: 3 }], place: "tube-rack", price: 14 },
  { key: "block", name: "6061-T6 Block 50x50x150", category: "cylinders-blocks", specs: { shape: "Block", material: "6061-T6", x: "50", y: "50", z: "150" }, pieces: [{ size: "f12", count: 2 }], place: "offcuts", price: 22 },
  { key: "rod40", name: "6061-T6 Cylinder Ø40mm 300mm", category: "cylinders-blocks", specs: { shape: "Cylinder", material: "6061-T6", od: "40", length: "300" }, pieces: [{ size: "m300", count: 2 }, { size: "m120", count: 1 }], place: "offcuts", price: 18 },
  { key: "pla", name: "PLA Black Filament", category: "filament", specs: { material: "PLA", color: "Black" }, pieces: [{ size: "f12", count: 3 }, { size: "f6", count: 1 }], place: "filament-shelf", price: 20 },
  { key: "petg", name: "PETG Gray Filament", category: "filament", specs: { material: "PETG", color: "Gray" }, pieces: [{ size: "f12", count: 1 }, { size: "f3", count: 1 }], place: "filament-shelf", price: 22, need: 3 },
  { key: "onyx", name: "Onyx Filament", category: "filament", specs: { material: "Onyx", color: "Black" }, pieces: [{ size: "f9", count: 1 }], place: "filament-shelf", price: 180 },
  // Order tutorials: raw stock bought by its piece size ("· 900×500", "· 1000 long" on the order pages).
  { key: "al10", name: "10 mm Aluminum plate", category: "aluminum-plates", specs: { material: "6061-T6", thickness: "10", size: "900x500" }, place: "plate-rack", price: 210 },
  { key: "al5s", name: "Aluminum plate 5mm", category: "aluminum-plates", specs: { material: "6061-T6", thickness: "5", size: "900x500" }, place: "plate-rack", price: 85 },
  { key: "box1x2", name: "Box tube 1x2", category: "square-tubes", specs: { material: "6061-T6", size: "50.8x25.4", wall: "1.6", length: "1000" }, pieces: [{ size: "m1000", count: 1 }], place: "tube-rack", price: 24 },
  { key: "tpu", name: "TPU 95A Black Filament", category: "filament", specs: { material: "TPU", color: "Black" }, pieces: [{ size: "f12", count: 1 }], place: "filament-shelf", price: 30 },
  // COTS & motion.
  { key: "gear14", name: '14T 20 DP 1/2" Hex Gear', category: "gears", specs: { teeth: "14", dp: "20 DP", bore: HEX }, stock: 10, place: "drawer-gears", price: 9, link: "https://wcproducts.com/products/20dp-gears" },
  { key: "gear60", name: '60T 20 DP 1/2" Hex Gear', category: "gears", specs: { teeth: "60", dp: "20 DP", bore: HEX }, stock: 4, place: "drawer-gears", price: 16, link: "https://wcproducts.com/products/20dp-gears" },
  { key: "pulley36", name: '36T HTD 5mm 9mm wide 1/2" Hex Pulley', category: "pulleys", specs: { teeth: "36", pitch: "HTD 5mm", width: "9", bore: HEX }, stock: 6, place: "drawer-gears", price: 12, link: "https://wcproducts.com/products/htd-pulleys" },
  { key: "belt80", name: "HTD 5mm 80T 9mm wide Belt", category: "belts", specs: { pitch: "HTD 5mm", teeth: "80", width: "9" }, stock: 8, place: "drawer-gears", price: 7, link: "https://wcproducts.com/products/htd-belts" },
  // No condition yet (conditions-variants/1 picks one).
  { key: "bearing", name: '1/2" Hex 1.125" OD 0.3125" thick Flanged Bearing', category: "bearings", specs: { bore: HEX, od: '1.125"', width: '0.3125"', flanged: "Flanged" }, stock: 40, need: 60, place: "drawer-bearings", price: 3.5, link: "https://wcproducts.com/products/bearings", noCondition: true },
  { key: "bearing8", name: "608 Bearing", category: "bearings", specs: { bore: "8", od: "22", width: "7", flanged: "Radial" }, stock: 10, place: "drawer-bearings", price: 0.8 },
  { key: "colson", name: '4" Colson Wheel', category: "wheels", specs: { type: "Colson", diameter: '4"', bore: HEX }, variants: [{ cond: "New", count: 4 }, { cond: "Worn", count: 4, note: "From the 2025 robot" }], place: "spares-shelf", price: 11, link: "https://www.andymark.com/products/4-in-colson-wheel" },
  { key: "compliant", name: '2" Compliant Wheel', category: "wheels", specs: { type: "Compliant", diameter: '2"', bore: HEX, durometer: "45A" }, stock: 6, need: 12, place: "spares-shelf", price: 8, link: "https://wcproducts.com/products/compliant-wheels" },
  { key: "hexhub", name: '1/2" Hex Hub', category: "hubs-adapters", specs: { kind: "Hex Hub", bore: HEX }, stock: 12, place: "drawer-gears", price: 6 },
  { key: "maxplanetary", name: "MaxPlanetary 25:1", category: "gearboxes", specs: { system: "MaxPlanetary", ratio: "25:1" }, stock: 2, place: "spares-shelf", price: 85, link: "https://www.revrobotics.com/rev-21-2100/" },
  // Electrical.
  { key: "kraken", name: "Kraken X60", category: "motors", stock: 0, variants: [{ cond: "New", count: 6 }, { cond: "Worn", count: 3, note: "From the 2025 robot" }, { cond: "Defective", count: 1, note: "Burnt winding" }], need: 12, place: "elec-shelf-1", price: 199.99, link: "https://wcproducts.com/products/kraken" },
  { key: "neo550", name: "NEO 550", category: "motors", stock: 2, need: 6, place: "elec-shelf-1", price: 27, link: "https://www.revrobotics.com/rev-21-1651/" },
  { key: "vortex", name: "NEO Vortex", category: "motors", stock: 4, place: "elec-shelf-1", price: 60, link: "https://www.revrobotics.com/rev-21-1652/" },
  { key: "sparkmax", name: "SPARK MAX Motor Controller", category: "controllers", stock: 5, place: "elec-shelf-2", price: 90, link: "https://www.revrobotics.com/rev-11-2158/" },
  { key: "cancoder", name: "CANcoder", category: "sensors", stock: 6, place: "sensor-bin", price: 70, link: "https://store.ctr-electronics.com/cancoder/" },
  { key: "throughbore", name: "REV Through Bore Encoder", category: "sensors", stock: 3, place: "sensor-bin", price: 48, link: "https://www.revrobotics.com/rev-11-1271/" },
  { key: "breaker", name: "40A Snap-Action Breaker", category: "power-distribution", stock: 24, place: "elec-shelf-2", price: 8 },
  { key: "battery", name: "12V 18Ah Battery", category: "power-distribution", stock: 0, variants: [{ cond: "New", count: 4 }, { cond: "Worn", count: 5, note: "2024–25 season" }, { cond: "Defective", count: 2, note: "Won't hold a charge" }], need: 10, place: "battery-shelf", price: 45 },
  { key: "wire12", name: "12 AWG Red/Black Wire", category: "wiring", stock: 3, place: "elec-shelf-2", price: 25, note: "Spools, 15 m each" },
  // Hardware.
  // A history to scroll (change-stock/5): received, used over the weeks, then counted.
  { key: "shcs", name: "M5x12 SHCS", category: "fasteners", specs: { kind: "SHCS (רגיל)", thread: "M5", length: "12" }, stock: 350, need: 500, place: "drawer-screws", price: 0.08, moves: [{ reason: "used", delta: -64, days: 20, who: "maya" }, { reason: "used", delta: -32, days: 14, who: "omer" }, { reason: "returned", delta: 6, days: 12, who: "omer" }, { reason: "used", delta: -48, days: 9, who: "maya" }, { reason: "counted", delta: -12, days: 6, who: "omer" }, { reason: "used", delta: -20, days: 3, who: "maya" }] },
  { key: "bhcs", name: "M5x16 Button Head", category: "fasteners", specs: { kind: "Button Head (כיפה)", thread: "M5", length: "16" }, stock: 120, place: "drawer-screws", price: 0.1, need: 100 },
  { key: "nylock", name: "M5 Nylock Nut", category: "fasteners", specs: { kind: "Nut / Washer", thread: "M5" }, stock: 400, place: "drawer-nuts", price: 0.05 },
  { key: "rivet", name: '3/16" Aluminum Rivet', category: "rivets", stock: 500, place: "drawer-nuts", price: 0.04 },
  { key: "loctite", name: "Loctite 243", category: "adhesives-tapes", stock: 2, place: "glue-bin", price: 9, note: "Blue, medium strength" },
  { key: "zipties", name: "Zip ties 200mm", category: "rigging-ties", stock: 300, place: "glue-bin", price: 0.02, need: 200 },
  { key: "dyneema", name: "Dyneema Rope 3mm", category: "rigging-ties", stock: 1, need: 3, place: "build-shelf", price: 18 },
  // Tools.
  { key: "endmill", name: "6mm 2-flute End Mill", category: "cnc-bits", stock: 0, variants: [{ cond: "New", count: 3 }, { cond: "Worn", count: 2 }], place: "tool-shelf", price: 24 },
  { key: "tap", name: "M5 Tap", category: "drills-taps", stock: 3, place: "tool-shelf", price: 7 },
  { key: "caliper", name: "Digital Caliper", category: "hand-tools", stock: 2, place: "tool-shelf", price: 30 },
  // Inventory tutorials (record/item-window … short-for-season): a gear still tagged 2026 with one
  // on the shelf, gears to split into variants, a motor to mark Defective, M5 nuts with no need yet.
  { key: "gear36", name: '36T 20 DP 1/2" Hex Gear', category: "gears", specs: { teeth: "36", dp: "20 DP", bore: HEX }, stock: 1, place: "drawer-gears", price: 13, link: "https://wcproducts.com/products/20dp-gears", season: "2026" },
  { key: "gear48", name: '48T 20 DP 1/2" Hex Gear', category: "gears", specs: { teeth: "48", dp: "20 DP", bore: HEX }, stock: 5, place: "drawer-gears", price: 15 , season: "2027" },
  { key: "gear30", name: '30T 20 DP 1/2" Hex Gear', category: "gears", specs: { teeth: "30", dp: "20 DP", bore: HEX }, variants: [{ cond: "New", count: 5 }, { cond: "Worn", count: 2, note: "Chipped teeth" }], place: "drawer-gears", price: 12 , season: "2027" },
  { key: "gear40", name: '40T 20 DP 1/2" Hex Gear', category: "gears", specs: { teeth: "40", dp: "20 DP", bore: HEX }, variants: [{ cond: "New", count: 2 }, { cond: "Worn", count: 3 }], place: "drawer-gears", price: 14 , season: "2027" },
  { key: "cim", name: "CIM Motor", category: "motors", specs: { model: "CIM" }, stock: 3, place: "elec-shelf-1", price: 32 , season: "2027" },
  // A second 8 mm bearing, so Bearings' Filters still offer a Type once ID 8 is picked.
  { key: "bearingf8", name: "8x22x7 Flanged Bearing", category: "bearings", specs: { bore: "8", od: "22", width: "7", flanged: "Flanged" }, stock: 6, place: "drawer-bearings", price: 1.2 , season: "2027" },
  // Never sorted into a category (Other): spacers to move into Hubs, adapters & spacers, and two
  // things that are long gone, to delete (move-delete-items).
  { key: "spacer025", name: '1/2" Hex Spacer 0.25"', category: "other", stock: 20, place: "glue-bin", price: 1.5 , season: "2027" },
  { key: "spacer050", name: '1/2" Hex Spacer 0.5"', category: "other", stock: 16, place: "glue-bin", price: 1.75 , season: "2027" },
  { key: "spacer100", name: '1/2" Hex Spacer 1"', category: "other", stock: 12, place: "glue-bin", price: 2 , season: "2027" },
  { key: "fabric", name: "Bumper fabric (2024, red)", category: "other", stock: 1, place: "spares-shelf" , season: "2027" },
  { key: "horns", name: "Broken servo horns", category: "other", stock: 6, place: "glue-bin" , season: "2027" },
  { key: "m5nut", name: "M5 Hex Nut", category: "fasteners", specs: { kind: "Nut / Washer", thread: "M5" }, stock: 12, place: "drawer-nuts", price: 0.03 , season: "2027" },
];
const itemId = (key: string) => demoId(`item:${key}`);
const itemByKey = new Map(ITEMS.map((i) => [i.key, i]));
const itemName = (key: string) => itemByKey.get(key)!.name;

// ---------- Robot, systems and parts ----------

type SystemDef = { key: string; name: string; code: string };
const SYSTEMS: SystemDef[] = [
  { key: "drivetrain", name: "Drivetrain", code: "1" },
  { key: "intake", name: "Intake", code: "2" },
  { key: "shooter", name: "Shooter", code: "3" },
  { key: "climber", name: "Climber", code: "4" },
  { key: "elevator", name: "Elevator", code: "5" },
];
const systemId = (key: string) => demoId(`system:${key}`);

type PartDef = {
  sys: string | null;
  key?: string; // when two rows share a name and have no part number ("608 bearing" ×2)
  pn?: string;
  undef?: boolean; // type not set yet (UNDEFINED)
  // What the 3D model's measurement stored (parts.geometry): a plate's thickness, Onshape's
  // material, so Suggest has something to read without a built model.
  plate?: number;
  onshapeMat?: string;
  name: string;
  qty: number;
  cots?: boolean;
  item?: string; // material (in-house) or the bought item (COTS)
  p1?: string;
  added?: { machine: string; qa?: boolean }[];
  // The status to pick (applyStatus), then counters on top: done[0] = Process 1, done[1] = the
  // first added process...
  status?: string;
  done?: number[];
  expect: string; // what partStatusLabel must read
  priority?: "critical" | "high" | "normal" | "low";
  deadline?: number; // days from now
  designer?: string;
  note?: string;
  est?: number;
  cotsQa?: boolean;
  orderQty?: number;
  delivery?: number; // days from now (In Route)
  restock?: boolean;
};

const PARTS: PartDef[] = [
  // Drivetrain (1xx): swerve modules (sub-assembly 11) and the frame.
  { sys: "drivetrain", pn: "1690-26-111-01", name: "Swerve Module Plate", qty: 8, item: "al3", p1: "laser", status: "In Stock", expect: "In Stock", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-111-02", name: "Module Spacer", qty: 16, item: "rod40", p1: "lathe", status: "Ready for QA", expect: "Ready for QA", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-112-01", name: "Wheel Hub", qty: 4, item: "pla", p1: "3d-bambu", status: "In Process 1", done: [1], expect: "Printing", designer: "yael", est: 95 },
  { sys: "drivetrain", pn: "1690-26-101-01", name: "Bellypan", qty: 1, item: "al3", p1: "laser", status: "Released", expect: "Released", priority: "high", deadline: 4, designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-101-02", name: "Frame Rail Front", qty: 2, item: "box4020", p1: "cnc", added: [{ machine: "countersunk" }], status: "Released P2", expect: "Released P2", designer: "yael", note: "Countersink the bottom holes only" },
  { sys: "drivetrain", pn: "1690-26-101-03", name: "Frame Rail Side", qty: 2, item: "box4020", p1: "cnc", status: "In Process 1", done: [1], expect: "Machining", designer: "yael" },
  { sys: "drivetrain", name: "Kraken X60", qty: 8, cots: true, item: "kraken", status: "In Stock", expect: "In Stock" },
  // Ordered 4 (typed: the shelf covered the robot already), so receiving it adds 4 (track-orders/3).
  { sys: "drivetrain", name: '4" Colson Wheel', qty: 4, cots: true, item: "colson", status: "Arrived", expect: "Arrived", orderQty: 4 },
  { sys: "drivetrain", name: "CANcoder", qty: 4, cots: true, item: "cancoder", status: "In Stock", cotsQa: true, expect: "Ready for QA" },
  { sys: "drivetrain", name: "M5x12 SHCS", qty: 64, cots: true, item: "shcs", status: "In Stock", expect: "In Stock" },
  // Intake (2xx): rollers (sub-assembly 22) and the pivot (23).
  { sys: "intake", pn: "1690-26-201-01", name: "Intake Side Plate", qty: 2, item: "al5", p1: "laser", status: "Gcoded", expect: "Gcoded", designer: "yael", priority: "high", deadline: 6 },
  // Released, 4 to cut and in no batch: Shop Fab's "+" walks it to Cutting, then Move to QA? (statuses-explained/4).
  { sys: "intake", pn: "1690-26-201-03", name: "Intake Gusset", qty: 4, item: "al3", p1: "laser", status: "Released", expect: "Released", designer: "yael" },
  { sys: "intake", pn: "1690-26-201-02", name: "Intake Bumper Plate", qty: 1, item: "pc3", p1: "laser", status: "Not Started", expect: "Not Started", designer: "yael" },
  { sys: "intake", pn: "1690-26-221-01", name: "Roller Shaft", qty: 3, item: "hexshaft", p1: "lathe", status: "Released", expect: "Released", designer: "yael" },
  { sys: "intake", pn: "1690-26-221-02", name: "Roller Spacer", qty: 6, item: "petg", p1: "3d-bambu", status: "Gcoded", expect: "Sliced", designer: "yael" },
  { sys: "intake", pn: "1690-26-231-01", name: "Pivot Bracket", qty: 2, item: "al5", p1: "zivudim", status: "In Factory", expect: "In Factory", designer: "yael" },
  { sys: "intake", name: "NEO 550", qty: 2, cots: true, item: "neo550", status: "In Order List", expect: "In Order List", orderQty: 4 },
  { sys: "intake", name: "SPARK MAX Motor Controller", qty: 2, cots: true, item: "sparkmax", status: "In Order List", expect: "In Order List" },
  { sys: "intake", name: '36T HTD 5mm 9mm wide 1/2" Hex Pulley', qty: 2, cots: true, item: "pulley36", status: "Released", expect: "Released" },
  { sys: "intake", name: "HTD 5mm 80T 9mm wide Belt", qty: 1, cots: true, item: "belt80", status: "In Route", expect: "In Route", delivery: 3 },
  { sys: "intake", name: '2" Compliant Wheel', qty: 12, cots: true, item: "compliant", status: "Seen", expect: "Seen" },
  // Shooter (3xx): side plates, flywheel (32) and hood (33).
  { sys: "shooter", pn: "1690-26-301-01", name: "Shooter Side Plate", qty: 2, item: "al5", p1: "laser", added: [{ machine: "countersunk" }], status: "In Process 2", done: [2, 1], expect: "In Process 2", designer: "itai", priority: "critical", deadline: 2 },
  { sys: "shooter", pn: "1690-26-301-02", name: "Shooter Gusset", qty: 4, item: "al3", p1: "laser", status: "Reproduction", expect: "Reproduction", designer: "itai", note: "Two came out bent, cut them again" },
  { sys: "shooter", pn: "1690-26-321-01", name: "Flywheel Shaft", qty: 1, item: "hexshaft", p1: "lathe", added: [{ machine: "manual-mill", qa: true }], done: [1, 0], expect: "Ready for QA", designer: "itai" },
  { sys: "shooter", pn: "1690-26-321-02", name: "Flywheel Hub", qty: 2, item: "onyx", p1: "3d-markforged", status: "Ready for QA", expect: "Ready for QA", designer: "itai" },
  { sys: "shooter", pn: "1690-26-321-03", name: "Feeder Gear 14T (bored)", qty: 2, item: "gear14", p1: "cots", added: [{ machine: "lathe" }], status: "Released", expect: "Released", designer: "itai", note: "Bore out to 8mm on the lathe after it arrives" },
  { sys: "shooter", pn: "1690-26-331-01", name: "Hood Plate", qty: 1, item: "al5", p1: "beth-el", status: "Released", expect: "Released", designer: "itai" },
  { sys: "shooter", pn: "1690-26-331-02", name: "Hood Arc", qty: 2, item: "al3", p1: "laser", added: [{ machine: "bending" }], status: "Post Processing", expect: "Post Processing", designer: "itai" },
  // Laser then Bending, cut and waiting for the press brake (statuses-explained/2).
  { sys: "shooter", pn: "1690-26-331-03", name: "Hood Bracket", qty: 2, item: "al3", p1: "laser", added: [{ machine: "bending" }], status: "Released P2", expect: "Released P2", designer: "itai" },
  { sys: "shooter", name: "Kraken X60", qty: 2, cots: true, item: "kraken", status: "Released", expect: "Released" },
  { sys: "shooter", name: '1/2" Hex 1.125" OD 0.3125" thick Flanged Bearing', qty: 6, cots: true, item: "bearing", status: "In Stock", expect: "In Stock" },
  { sys: "shooter", name: "REV Through Bore Encoder", qty: 1, cots: true, item: "throughbore", status: "Not Started", expect: "Not Started" },
  // Climber (4xx): arms and hooks (42).
  { sys: "climber", pn: "1690-26-401-01", name: "Climber Arm", qty: 2, item: "box4020", p1: "cnc", status: "Secondary Production", expect: "Secondary Production", designer: "dana" },
  { sys: "climber", pn: "1690-26-411-01", name: "Winch Drum", qty: 1, item: "rod40", p1: "lathe", status: "Spare Production", expect: "Spare Production", designer: "dana" },
  { sys: "climber", pn: "1690-26-421-01", name: "Hook", qty: 2, item: "block", p1: "cnc", status: "Not Started", expect: "Not Started", designer: "dana" },
  { sys: "climber", pn: "1690-26-421-02", name: "Hook Pad", qty: 2, item: "tpu", p1: "3d-bambu", status: "Not Started", expect: "Not Started", designer: "dana" },
  { sys: "climber", name: "MaxPlanetary 25:1", qty: 1, cots: true, item: "maxplanetary", status: "Not Started", expect: "Not Started" },
  { sys: "climber", name: "Dyneema Rope 3mm", qty: 1, cots: true, item: "dyneema", status: "In Stock", expect: "In Stock" },
  // Elevator (5xx): early in design.
  { sys: "elevator", pn: "1690-26-501-01", name: "Carriage Plate", qty: 2, item: "al5", p1: "laser", status: "Not Started", expect: "Not Started", designer: "itai" },
  { sys: "elevator", pn: "1690-26-501-02", name: "Cable Guide", qty: 4, item: "petg", p1: "3d-pcbway", status: "Released", expect: "Released", designer: "itai" },
  { sys: "elevator", pn: "1690-26-511-01", name: "Stage Bearing Block", qty: 8, item: "block", p1: "cnc", status: "In Spare Stock", expect: "In Spare Stock", designer: "itai" },
  // BOM tutorials (record/system-bom … ai-review): bearings and more than 8 kinds of screws on the
  // Drivetrain (its Screws card opens into threads), Intake parts nobody set up yet (Suggest
  // setup, Select undefined), Elevator plates with no material (Bulk edit, + Material, Suggest's
  // "Rounded to nearest"), two 608 bearing rows to merge, Climber parts to count and release.
  { sys: "drivetrain", name: '1/2" Hex 1.125" OD 0.3125" thick Flanged Bearing', qty: 16, cots: true, item: "bearing", status: "In Stock", expect: "In Stock" },
  { sys: "drivetrain", name: "608 Bearing", qty: 8, cots: true, item: "bearing8", status: "In Stock", expect: "In Stock" },
  { sys: "drivetrain", name: "M5x16 Button Head", qty: 32, cots: true, item: "bhcs", status: "In Stock", expect: "In Stock" },
  { sys: "drivetrain", name: "M5 Nylock Nut", qty: 48, cots: true, item: "nylock", status: "In Stock", expect: "In Stock" },
  { sys: "drivetrain", name: '3/16" Aluminum Rivet', qty: 120, cots: true, item: "rivet", status: "In Stock", expect: "In Stock" },
  { sys: "drivetrain", name: "M4x10 SHCS", qty: 16, cots: true, status: "Released", expect: "Released" },
  { sys: "drivetrain", name: "M4x8 Button Head", qty: 8, cots: true, status: "Released", expect: "Released" },
  { sys: "drivetrain", name: "M3x8 SHCS", qty: 12, cots: true, status: "Released", expect: "Released" },
  { sys: "drivetrain", name: "M6x20 SHCS", qty: 8, cots: true, status: "Released", expect: "Released" },
  { sys: "drivetrain", name: '#10-32 x 1/2" Button Head', qty: 24, cots: true, status: "Released", expect: "Released" },
  { sys: "intake", pn: "1690-26-231-02", name: "Intake Hard Stop", qty: 2, undef: true, plate: 5, onshapeMat: "Aluminum - 6061", expect: "Not Started", designer: "yael" },
  { sys: "intake", pn: "1690-26-201-04", name: "Intake Side Cover", qty: 2, undef: true, plate: 3, onshapeMat: "Polycarbonate", expect: "Not Started", designer: "yael" },
  { sys: "intake", pn: "1690-26-221-04", name: "Roller Bushing", qty: 6, undef: true, onshapeMat: "PLA", expect: "Not Started", designer: "yael" },
  // Bearings for the Intake's side plates (assembly-write/2 searches "bearing" in the Intake's parts).
  { sys: "intake", name: '1/2" Hex 1.125" OD 0.3125" thick Flanged Bearing', qty: 4, cots: true, item: "bearing", status: "In Stock", expect: "In Stock" },
  // Set up but its type never picked: Suggest setup leaves it, the system page's Select undefined picks it.
  { sys: "intake", pn: "1690-26-201-05", name: "Intake Cross Bar", qty: 1, undef: true, item: "box4020", p1: "cnc", expect: "Not Started", designer: "yael" },
  { sys: "elevator", pn: "1690-26-502-01", name: "Elevator Side Plate L", qty: 1, plate: 6.35, onshapeMat: "Aluminum - 6061", expect: "Not Started", designer: "itai" },
  { sys: "elevator", pn: "1690-26-502-02", name: "Elevator Side Plate R", qty: 1, plate: 6.35, onshapeMat: "Aluminum - 6061", expect: "Not Started", designer: "itai" },
  { sys: "elevator", pn: "1690-26-511-02", name: "Carriage Back Plate", qty: 1, plate: 6.35, onshapeMat: "Aluminum - 6061", expect: "Not Started", designer: "itai" },
  { sys: "elevator", pn: "1690-26-511-03", name: "Carriage Top Plate", qty: 1, plate: 6.35, onshapeMat: "Aluminum - 6061", expect: "Not Started", designer: "itai" },
  { sys: "elevator", pn: "1690-26-521-01", name: "Stage Cross Plate", qty: 2, plate: 6.35, onshapeMat: "Aluminum - 6061", expect: "Not Started", designer: "itai" },
  { sys: "elevator", pn: "1690-26-521-02", name: "Belt Clamp Plate", qty: 4, plate: 6.35, onshapeMat: "Aluminum - 6061", expect: "Not Started", designer: "itai" },
  { sys: "elevator", pn: "1690-26-511-04", name: "Carriage Spacer Plate", qty: 2, item: "al3", p1: "laser", status: "Not Started", expect: "Not Started", designer: "itai" },
  { sys: "elevator", pn: "1690-26-501-03", name: "Chain Guard", qty: 1, item: "pc3", p1: "laser", status: "Not Started", expect: "Not Started", designer: "itai" },
  { sys: "elevator", key: "608-a", name: "608 bearing", qty: 4, cots: true, status: "Not Started", expect: "Not Started" },
  { sys: "elevator", key: "608-b", name: "608 bearing", qty: 4, cots: true, status: "Not Started", expect: "Not Started" },
  { sys: "climber", pn: "1690-26-421-03", name: "Hook Plate", qty: 4, item: "al5", p1: "laser", status: "In Process 1", done: [3], expect: "Cutting", designer: "dana" },
  { sys: "climber", pn: "1690-26-411-02", name: "Winch Plate", qty: 4, item: "al3", p1: "laser", status: "Released", expect: "Released", designer: "dana" },
  { sys: "climber", pn: "1690-26-401-02", name: "Arm Gusset", qty: 2, item: "al3", p1: "laser", status: "Released", expect: "Released", designer: "dana" },
  // Inventory sent this to Released to refill the shelf (no robot).
  { sys: null, name: "M5x12 SHCS", qty: 200, cots: true, item: "shcs", status: "Released", expect: "Released", restock: true },
  // A second one with no product link yet (restock-from-inventory/3 adds one from the stores).
  { sys: null, name: "Dyneema Rope 3mm", qty: 2, cots: true, item: "dyneema", status: "Released", expect: "Released", restock: true },
  // To Fab tutorials (record/shop-fab-batches … factory-fab): Drivetrain plates released for the
  // laser, to pick with ＋ Batch and box select; batches to count in (Skid Plate at 3/4, a bracket batch
  // with a part in Post Processing, a Laser → CNC batch with one part waiting for QA before P2); a
  // lathe part to make COTS → LATHE; Bambu prints to pack; Beth El and Zivudim plates.
  { sys: "drivetrain", pn: "1690-26-102-01", name: "Battery Plate", qty: 1, item: "al3", p1: "laser", status: "Released", expect: "Released", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-102-02", name: "Electronics Plate", qty: 1, item: "al3", p1: "laser", status: "Released", expect: "Released", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-102-03", name: "Bumper Bracket", qty: 4, item: "al3", p1: "laser", status: "Released", expect: "Released", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-102-04", name: "Radio Mount", qty: 2, item: "al3", p1: "laser", status: "Released", expect: "Released", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-102-05", name: "Camera Plate", qty: 2, item: "al3", p1: "laser", status: "Released", expect: "Released", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-102-06", name: "Corner Gusset", qty: 8, item: "al3", p1: "laser", status: "Released", expect: "Released", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-103-01", name: "Skid Plate", qty: 4, item: "al5", p1: "laser", status: "In Process 1", done: [3], expect: "Cutting", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-103-02", name: "Motor Plate", qty: 4, item: "al3", p1: "laser", status: "In Process 1", done: [2], expect: "Cutting", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-103-03", name: "Sensor Bracket", qty: 2, item: "al3", p1: "laser", status: "Ready for QA", done: [2], expect: "Ready for QA", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-103-04", name: "Wire Tray", qty: 2, item: "al3", p1: "laser", status: "Post Processing", expect: "Post Processing", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-104-01", name: "Gearbox Plate", qty: 4, item: "al5", p1: "laser", added: [{ machine: "cnc" }], status: "In Process 1", done: [3], expect: "Cutting", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-104-02", name: "Gearbox Cover", qty: 4, item: "al5", p1: "laser", added: [{ machine: "cnc", qa: true }], done: [4, 0], expect: "Ready for QA", designer: "yael" },
  { sys: "drivetrain", pn: "1690-26-121-01", name: "Wheel Axle", qty: 4, item: "hexshaft", p1: "lathe", status: "Released", expect: "Released", designer: "yael" },
  { sys: "shooter", pn: "1690-26-341-01", name: "Note Guide", qty: 2, item: "pla", p1: "3d-bambu", status: "Released", expect: "Released", designer: "itai" },
  { sys: "shooter", pn: "1690-26-341-02", name: "Sensor Mount", qty: 2, item: "pla", p1: "3d-bambu", status: "Released", expect: "Released", designer: "itai" },
  { sys: "shooter", pn: "1690-26-341-03", name: "Cable Clip", qty: 8, item: "pla", p1: "3d-bambu", status: "Released", expect: "Released", designer: "itai" },
  { sys: "shooter", pn: "1690-26-341-04", name: "Bumper Corner", qty: 4, item: "pla", p1: "3d-bambu", status: "Released", expect: "Released", designer: "itai" },
  { sys: "shooter", pn: "1690-26-342-01", name: "Camera Hood", qty: 1, item: "pla", p1: "3d-bambu", status: "Released", expect: "Released", designer: "itai" },
  { sys: "shooter", pn: "1690-26-342-02", name: "LED Holder", qty: 2, item: "pla", p1: "3d-bambu", status: "Released", expect: "Released", designer: "itai" },
  { sys: "shooter", pn: "1690-26-332-01", name: "Hood Side Plate", qty: 2, item: "al5", p1: "beth-el", status: "Released", expect: "Released", designer: "itai" },
  { sys: "climber", pn: "1690-26-431-01", name: "Climber Base Plate", qty: 1, item: "al5", p1: "zivudim", status: "Released", expect: "Released", designer: "dana" },
  // Orders tutorials (record/how-ordering-works … order-history): more vendors on the Order List,
  // a MaxPlanetary line to work out (8 needed, 2 on the shelf: 6 to order), raw stock with no vendor
  // by kind (plates, box tubes, bearings), two box tube lengths on Released to merge.
  { sys: "elevator", name: '14T 20 DP 1/2" Hex Gear', qty: 12, cots: true, item: "gear14", status: "In Order List", expect: "In Order List" },
  { sys: "elevator", name: '60T 20 DP 1/2" Hex Gear', qty: 6, cots: true, item: "gear60", status: "In Order List", expect: "In Order List" },
  { sys: "elevator", name: '1/2" Hex 1.125" OD 0.3125" thick Flanged Bearing', qty: 48, cots: true, item: "bearing", status: "In Order List", expect: "In Order List" },
  { sys: "climber", name: "NEO Vortex", qty: 6, cots: true, item: "vortex", status: "In Order List", expect: "In Order List" },
  { sys: "elevator", name: "MaxPlanetary 25:1", qty: 8, cots: true, item: "maxplanetary", status: "In Order List", expect: "In Order List" },
  { sys: "elevator", name: "10 mm Aluminum plate", qty: 2, cots: true, item: "al10", status: "In Order List", expect: "In Order List" },
  { sys: "elevator", name: "Aluminum plate 5mm", qty: 4, cots: true, item: "al5s", status: "In Order List", expect: "In Order List" },
  { sys: "climber", name: "Box tube 1x2", qty: 3, cots: true, item: "box1x2", status: "In Order List", expect: "In Order List" },
  { sys: "elevator", name: "608 Bearing", qty: 8, cots: true, item: "bearing8", status: "In Order List", expect: "In Order List" },
  // Released and linked to a shelf item (only those can go to the Order List): to send on.
  { sys: "shooter", name: "SPARK MAX Motor Controller", qty: 2, cots: true, item: "sparkmax", status: "Released", expect: "Released" },
  { sys: "climber", name: "40A Snap-Action Breaker", qty: 30, cots: true, item: "breaker", status: "Released", expect: "Released" },
  { sys: "climber", name: "REV Through Bore Encoder", qty: 4, cots: true, item: "throughbore", status: "Released", expect: "Released" },
  { sys: "elevator", name: "Zip ties 200mm", qty: 400, cots: true, item: "zipties", status: "Released", expect: "Released" },
  { sys: "elevator", name: "M5 Nylock Nut", qty: 450, cots: true, item: "nylock", status: "Released", expect: "Released" },
  { sys: "climber", name: "Box tube 1x2 – 450 mm", qty: 2, cots: true, item: "box1x2", status: "Released", expect: "Released" },
  { sys: "climber", name: "Box tube 1x2 – 300 mm", qty: 2, cots: true, item: "box1x2", status: "Released", expect: "Released" },
  { sys: "climber", pn: "1690-26-431-02", name: "Winch Cover", qty: 2, item: "al3", p1: "zivudim", status: "Released", expect: "Released", designer: "dana" },
];
const partKey = (p: PartDef) => `part:${p.sys ?? "general"}:${p.key ?? p.pn ?? p.name}`;
const partId = (p: PartDef) => demoId(partKey(p));
const partByPn = (pn: string) => PARTS.find((p) => p.pn === pn)!;
// A made-up Onshape identity, so model keys (did:eid:partId) and "Open in Onshape" have something.
const fakeHex = (name: string, n = 24) => demoId(name).replace(/-/g, "").slice(-n).padStart(n, "0");
const DID = fakeHex("onshape:did");
const partOnshapeId = (p: PartDef) => `J${fakeHex(`onshape:part:${partKey(p)}`, 4).toUpperCase()}`;

const BATCHES = [
  { key: "laser-3mm", name: "Laser – 3mm plates", machine: "laser", madeBy: "omer", color: "#38bdf8", parts: ["1690-26-101-01"] },
  { key: "laser-5mm", name: "Laser – 5mm plates", machine: "laser", madeBy: "omer", color: "#f472b6", parts: ["1690-26-201-01"] },
  { key: "cnc-rails", name: "CNC – frame rails", machine: "cnc", madeBy: "maya", color: "#a3e635", parts: ["1690-26-101-02", "1690-26-101-03"] },
  { key: "bambu-pla", name: "Bambu – PLA hubs", machine: "3d-bambu", printer: "p2s", madeBy: "maya", color: "#fbbf24", parts: ["1690-26-112-01"] },
  // The signed-in account's own (the recorder names it "Demo Admin"): the dashboard's Shop Fab box
  // says "You have 2" (record/robot-dashboard.ts).
  { key: "lathe-rollers", name: "Lathe – roller shafts", machine: "lathe", madeBy: "me", color: "#c084fc", parts: ["1690-26-221-01"] },
  { key: "laser-climber", name: "Laser – climber plates", machine: "laser", madeBy: "me", color: "#fb923c", parts: ["1690-26-411-02", "1690-26-401-02"] },
  // To Fab tutorials (count-parts-made, multi-process-parts, print-parts, factory-fab).
  { key: "laser-skid", name: "Laser – skid plate", machine: "laser", madeBy: "omer", color: "#22d3ee", parts: ["1690-26-103-01"] },
  { key: "laser-brackets", name: "Laser – brackets", machine: "laser", madeBy: "maya", color: "#e879f9", parts: ["1690-26-103-02", "1690-26-103-03", "1690-26-103-04"] },
  { key: "laser-gearbox", name: "Laser – gearbox plates", machine: "laser", madeBy: "omer", color: "#34d399", parts: ["1690-26-104-01", "1690-26-104-02"] },
  { key: "bambu-mounts", name: "Bambu – mounts", machine: "3d-bambu", printer: "h2d", madeBy: null, color: "#f59e0b", parts: ["1690-26-342-01", "1690-26-342-02"] },
  { key: "pcbway-guides", name: "PCBway – cable guides", machine: "3d-pcbway", madeBy: null, color: "#60a5fa", parts: ["1690-26-501-02"] },
];
const ME = "Demo Admin";

// ---------- The seed ----------

async function main() {
  const wipeOnly = process.argv.includes("--wipe");
  const pool = new Pool({ connectionString: localDatabaseUrl(), max: 2 });
  const db = drizzle(pool, { schema });
  const host = new URL(process.env.DATABASE_URL!).host;
  console.log(`Demo seed → ${host} (local)`);

  await db.transaction(async (tx) => {
    await wipe(tx);
    if (wipeOnly) return;
    await ensureLists(tx);
    const conditions = await conditionIds(tx);
    await seedPlaces(tx);
    await seedRobot(tx);
    await seedMembers(tx);
    await seedItems(tx, conditions);
    await seedParts(tx);
    await seedVersions(tx);
    await seedFab(tx);
    await seedCots(tx);
    await seedReviews(tx);
    await seedCad(tx);
    await seedAssembly(tx);
    await seedStations(tx);
    await seedTeam(tx);
  });
  if (!wipeOnly) writePictures(ZONES.map((z) => ({ ...z.picture, spots: [...z.spots, ...(z.drawn ?? [])] })));

  const counts = await pool.query(
    `SELECT (SELECT count(*) FROM parts WHERE id::text LIKE $1) AS parts,
            (SELECT count(*) FROM inventory_items WHERE id::text LIKE $1) AS items,
            (SELECT count(*) FROM inventory_locations WHERE id::text LIKE $1) AS places,
            (SELECT count(*) FROM members WHERE id::text LIKE $1) AS members`,
    [`${DEMO_PREFIX}-%`],
  );
  await pool.end();
  console.log(wipeOnly ? "Wiped the demo rows." : `Done: ${JSON.stringify(counts.rows[0])}. Robot "${DEMO_ROBOT_NAME}" = ${DEMO_ROBOT_ID}`);
}

async function wipe(tx: Tx) {
  // The three PC stations are fixed items (config/stations.ts), not demo rows: only the demo PCs
  // go, and each station's count is its PCs left (seedStations adds the demo PCs again).
  await tx.execute(sql`DELETE FROM inventory_devices WHERE ${isDemo("id")}`);
  await tx.execute(sql`UPDATE inventory_items i SET in_stock = (SELECT count(*) FROM inventory_devices d WHERE d.item_id = i.id) WHERE i.station IS NOT NULL`);
  // Carts, AI logs and restock cards aren't under the robot; the rest goes with it, its items or
  // its members (ON DELETE CASCADE).
  await tx.execute(sql`DELETE FROM cots_carts WHERE ${isDemo("id")}`);
  await tx.execute(sql`DELETE FROM ai_logs WHERE ${isDemo("id")}`);
  // What recordings made on the demo rows (record/ai-review.ts runs Suggest setup, manual-parts.ts
  // deletes a part, new-robot.ts creates "Demo Bot 2"): AI logs of changes to demo parts, trash
  // entries holding demo rows, and that robot.
  await tx.execute(sql`DELETE FROM ai_logs WHERE batch_id IN (SELECT batch_id FROM part_history WHERE ${isDemo("part_id")})`);
  await tx.execute(sql`DELETE FROM deleted_records WHERE rows::text LIKE ${`%${DEMO_PREFIX}-%`}`);
  await tx.execute(sql`DELETE FROM robots WHERE name = ${`${DEMO_ROBOT_NAME} 2`}`);
  // Recent actions' × on a seeded visit is kept per member (the dev account isn't a demo row).
  await tx.execute(sql`DELETE FROM dismissed_actions WHERE ${isDemo("visit_id")}`);
  // The Intake's kept Onshape version list (seedCad) and the 3D model row a CAD recording adds
  // (demoModel.ts) are keyed by the made-up document / robot id, not a demo row id.
  await tx.execute(sql`DELETE FROM onshape_cache WHERE key = ${`doc-versions:${DID}`} OR key LIKE ${`robot-model:${DEMO_ROBOT_ID}%`}`);
  // The order tutorials' own rows (record/vendor-carts.ts, restock-from-inventory.ts): carts made of
  // demo parts and the restock cards Inventory sent for demo items (their ids aren't demo ids).
  await tx.execute(sql`DELETE FROM cots_carts WHERE id IN (SELECT cart_id FROM cots_cart_members WHERE ${isDemo("part_id")})`);
  await tx.execute(sql`DELETE FROM parts WHERE restock AND ${isDemo("inventory_item_id")}`);
  await tx.execute(sql`DELETE FROM robots WHERE ${isDemo("id")}`);
  await tx.execute(sql`DELETE FROM parts WHERE ${isDemo("id")}`);
  await tx.execute(sql`DELETE FROM inventory_items WHERE ${isDemo("id")}`);
  // Spots the Settings → Map recordings pin on demo zones get ids of their own.
  await tx.execute(sql`DELETE FROM inventory_locations WHERE ${isDemo("id")} OR ${isDemo("parent_id")}`);
  await tx.execute(sql`DELETE FROM join_requests WHERE ${isDemo("user_id")}`);
  // A join request approved on Members (manage-members/1) became a member with an id of its own.
  await tx.execute(sql`DELETE FROM members WHERE ${isDemo("id")} OR ${isDemo("user_id")}`);
  // The dev account's connector links the seed made (use-from-claude); the made-up nightly backups
  // (no file in R2: their size ends in 690 bytes, see seedTeam).
  await tx.execute(sql`DELETE FROM mcp_tokens WHERE ${isDemo("id")}`);
  await tx.execute(sql`DELETE FROM stored_files WHERE kind = 'backup' AND key LIKE 'backups/orbitparts-%' AND bytes % 1000 = 690`);
  // What the Settings recordings add to the team's lists (settings-lists, settings-categories):
  // made-up names no real list has.
  await tx.execute(sql`DELETE FROM base_materials WHERE name IN ('Titanium', 'Titanium Gr5')`);
  await tx.execute(sql`DELETE FROM bores WHERE name = ${'1/4" Hex'}`);
  await tx.execute(sql`DELETE FROM inventory_conditions WHERE label = 'Needs repair'`);
  await tx.execute(sql`DELETE FROM inventory_categories WHERE id = 'pneumatics' OR id LIKE 'pneumatics-%'`);
}

// The team-wide lists the app seeds on first read; a database that already has some keeps them
// and only gets the missing ones (never changed or deleted here).
async function ensureLists(tx: Tx) {
  await tx
    .insert(s.inventoryCategories)
    .values(DEFAULT_CATEGORIES.map((c, i) => ({ id: c.id, label: c.label, noun: c.noun, group: c.group, sheet: !!c.sheet, devices: !!c.devices, position: i, fields: c.fields, image: c.image ?? null })))
    .onConflictDoNothing();
  // A category made bare by a test (no fields, no picture: Bearings, plates, box tubes, blocks in a
  // dev database) is put back as the app defines it, or its spec filters, names and pieces are
  // missing from every recording. Categories someone set up (any field) are left as they are.
  for (const c of DEFAULT_CATEGORIES)
    if (c.fields.length)
      await tx
        .update(s.inventoryCategories)
        .set({ group: c.group, fields: c.fields, sheet: !!c.sheet, image: c.image ?? null })
        .where(sql`${s.inventoryCategories.id} = ${c.id} AND ${s.inventoryCategories.fields} = '[]'::jsonb`);
  await tx.insert(s.baseMaterials).values(BASE_MATERIALS.map((name, position) => ({ name, position }))).onConflictDoNothing();
  await tx.insert(s.bores).values(BORES.map((name, position) => ({ name, position }))).onConflictDoNothing();
  await tx
    .insert(s.inventoryConditions)
    .values([
      { label: "New", color: "emerald" },
      { label: "Worn", color: "#f59e0b" },
      { label: "Defective", color: "#ef4444", uncounted: true },
    ])
    .onConflictDoNothing();
}

async function conditionIds(tx: Tx) {
  const rows = await tx.select({ id: s.inventoryConditions.id, label: s.inventoryConditions.label, uncounted: s.inventoryConditions.uncounted }).from(s.inventoryConditions);
  const by = new Map(rows.map((r) => [r.label, r]));
  return { New: by.get("New")!, Worn: by.get("Worn")!, Defective: by.get("Defective")! };
}

async function seedPlaces(tx: Tx) {
  const names = ZONES.flatMap((z) => [z.name, ...z.spots.map((p) => p.name)]);
  const taken = await tx.select({ name: s.inventoryLocations.name }).from(s.inventoryLocations).where(inArray(s.inventoryLocations.name, names));
  if (taken.length) throw new Error(`These place names are already used by places the seed didn't make: ${taken.map((t) => t.name).join(", ")}`);
  await tx.insert(s.inventoryLocations).values(
    ZONES.map((z, i) => ({
      id: placeId(z.key),
      name: z.name,
      outline: z.outline,
      color: z.color,
      imageKey: pictureUrl(z.picture.file),
      imageW: z.picture.w,
      imageH: z.picture.h,
      facing: z.facing,
      panorama: z.picture.panorama ?? null,
      position: 100 + i,
    })),
  );
  await tx.insert(s.inventoryLocations).values(
    ZONES.flatMap((z) =>
      z.spots.map((p, i) => ({
        id: placeId(p.key),
        name: p.name,
        parentId: placeId(z.key),
        spotX: p.x,
        spotY: p.y,
        spotW: p.w,
        spotH: p.h,
        kind: p.kind,
        linkId: p.link ? placeId(p.link) : null,
        position: i,
      })),
    ),
  );
}

async function seedRobot(tx: Tx) {
  await tx.insert(s.robots).values({ id: DEMO_ROBOT_ID, name: DEMO_ROBOT_NAME, year: 2026, code: "DB", deadline: inDays(45), checkLimits: { weightKg: 56 }, createdAt: ago(60) });
  await tx.insert(s.systems).values(
    SYSTEMS.map((sys, i) => ({
      id: systemId(sys.key),
      robotId: DEMO_ROBOT_ID,
      name: sys.name,
      // Where made parts wait (Shop map → a system's drawer per status).
      drawers: (sys.key === "drivetrain" || sys.key === "shooter" ? { "Ready for QA": placeId("drawer-qa"), "In Stock": placeId("build-shelf") } : {}) as Record<string, string>,
      // The Intake is linked to Onshape (made-up ids, nothing calls Onshape), so its page has
      // Versions, the CAD chip and Open in Onshape (seedVersions).
      ...(sys.key === "intake" ? { assemblyUrl: `https://cad.onshape.com/documents/${DID}/w/${fakeHex("onshape:wid")}/e/${fakeHex("onshape:asm:intake")}`, lastSyncedAt: ago(1) } : {}),
      createdAt: ago(60, -i),
    })),
  );
}

async function seedMembers(tx: Tx) {
  await tx.insert(s.members).values(
    MEMBERS.map((m, i) => ({
      id: memberId(m.key),
      userId: demoId(`user:${m.key}`),
      email: `${m.key}@demo.orbitparts.test`,
      name: m.name,
      isAdmin: !!m.admin,
      isMentor: !!m.mentor,
      team: m.team,
      onshapeConnected: !!m.onshape,
      systemId: m.system ? systemId(m.system) : null,
      createdAt: ago(50 - i),
    })),
  );
  await tx.insert(s.joinRequests).values({ userId: demoId("user:tom"), email: "tom@demo.orbitparts.test", name: "Tom Avraham", createdAt: ago(0, 3) });
}

type Conditions = Awaited<ReturnType<typeof conditionIds>>;

async function seedItems(tx: Tx, cond: Conditions) {
  const uncounted = new Set(Object.values(cond).filter((c) => c.uncounted).map((c) => c.id));
  const moves: (typeof s.inventoryMoves.$inferInsert)[] = [];
  const rows = ITEMS.map((it, n) => {
    const id = itemId(it.key);
    const variants = (it.variants ?? []).map((v, i) => ({ id: demoId(`variant:${it.key}:${i}`), conditionId: cond[v.cond].id, count: v.count, note: v.note ?? null }));
    let inStock = it.stock ?? 0;
    if (it.pieces) {
      const base = pieceBase(it.specs ?? {}, it.name, it.category);
      inStock = Math.round(it.pieces.reduce((sum, p) => sum + pieceRatio(p.size, base) * p.count, 0) * 1000) / 1000;
    }
    if (variants.length) inStock = variants.reduce((sum, v) => sum + (uncounted.has(v.conditionId) ? 0 : v.count), 0);
    // Its history: received a while ago (per variant), some used since.
    const later = it.moves ?? [];
    const received = variants.length ? variants.filter((v) => !uncounted.has(v.conditionId)).map((v) => ({ delta: v.count, variantId: v.id })) : [{ delta: inStock - later.reduce((sum, m) => sum + m.delta, 0), variantId: null }];
    for (const r of received) moves.push({ id: demoId(`move:${it.key}:in:${r.variantId}`), itemId: id, delta: r.delta, reason: "received", memberId: memberId("omer"), via: "ui", variantId: r.variantId, at: ago(later.length ? 30 : 30 - (n % 20), n) });
    later.forEach((m, i) => moves.push({ id: demoId(`move:${it.key}:${i}`), itemId: id, delta: m.delta, reason: m.reason, memberId: memberId(m.who ?? "omer"), via: "ui", at: ago(m.days, i) }));
    if (!later.length && !it.pieces && !variants.length && inStock >= 4) {
      const used = Math.max(1, Math.round(inStock / 6));
      moves[moves.length - 1].delta = inStock + used;
      // A page visit per day, so Inventory's Recent actions has boxes (it groups moves by visit).
      moves.push({ id: demoId(`move:${it.key}:used`), itemId: id, delta: -used, reason: "used", memberId: memberId("maya"), via: "ui", visitId: demoId(`visit:inventory:${n % 9}`), page: "/inventory", at: ago(n % 9, 2) });
    }
    return {
      id,
      name: it.name,
      category: it.category,
      specs: it.specs ?? {},
      cotsLinks: it.link ? [{ url: it.link }] : [],
      conditionId: variants.length || it.noCondition ? null : cond.New.id,
      locationId: placeId(it.place),
      inStock,
      pieces: it.pieces ?? [],
      variants,
      seasonNeed: it.need ?? null,
      seasonNeedNew: it.variants && it.need ? Math.round(it.need / 2) : null,
      note: it.note ?? null,
      price: it.price ?? null,
      seasonTag: it.season ?? ((n % 7 === 3 ? "2026" : "2027") as "2026" | "2027"),
      createdAt: ago(40, n),
    };
  });
  await tx.insert(s.inventoryItems).values(rows);
  await tx.insert(s.inventoryMoves).values(moves);
}

// The stock shape the 3D model's review would have measured, so the robot's Raw stock planner
// (robot-inventory tutorial) has sizes to lay out: a plate part's outline, a tube's or shaft's
// length. Made-up but steady sizes from the part's key.
function stockShape(p: PartDef, item: ItemDef | null): { shape: Shape } | null {
  if (!item) return null;
  const h = parseInt(demoId(partKey(p)).slice(-6), 16);
  const pick = (min: number, max: number, salt: number) => Math.round((min + (((h >> salt) & 255) / 255) * (max - min)) / 5) * 5;
  if (item.category === "aluminum-plates" || item.category === "polycarbonate") {
    const t = Number(item.specs?.thickness ?? 3);
    const big = /bellypan|side plate|base plate|cover|plate l|plate r/i.test(p.name);
    const a = big ? pick(380, 620, 0) : pick(90, 300, 0);
    const b = big ? pick(180, 360, 8) : pick(50, Math.min(a, 220), 8);
    return { shape: { kind: "plate", t, d1: Math.min(a, b), d2: Math.max(a, b) } };
  }
  if (item.key === "box4020") return { shape: { kind: "box-tube", d1: 20, d2: 40, wall: 2, length: pick(300, 780, 0) } };
  if (item.key === "hexshaft") return { shape: { kind: "hex", d1: 12.7, d2: 14.7, length: pick(120, 420, 0) } };
  if (item.key === "rod40") return { shape: { kind: "rod", d1: 40, d2: 40, length: pick(20, 90, 0) } };
  return null;
}

function partFields(p: PartDef) {
  const added: AddedProcess[] = (p.added ?? []).map((a) => ({ machine: a.machine, done: 0, qa: !!a.qa }));
  const input: StatusInput = {
    classification: p.cots ? "cots" : p.undef ? "undefined" : "inhouse",
    quantity: p.qty,
    designState: null,
    process1: p.cots ? null : (p.p1 ?? null),
    doneProcess1: 0,
    addedProcesses: added,
    qaHeld: false,
    cotsQa: !!p.cotsQa,
  };
  if (p.status) Object.assign(input, p.cots ? { designState: p.status } : applyStatus(p.status, input));
  if (p.done) {
    input.doneProcess1 = p.done[0] ?? input.doneProcess1;
    input.addedProcesses = input.addedProcesses.map((a, i) => ({ ...a, done: p.done![i + 1] ?? a.done, qaDone: (p.done![i + 1] ?? 0) > 0 || a.qaDone }));
  }
  return input;
}

async function seedParts(tx: Tx) {
  const wrong: string[] = [];
  const rows = PARTS.map((p, n) => {
    const st = partFields(p);
    const label = partStatusLabel(st);
    if (label !== p.expect) wrong.push(`${p.pn ?? p.name}: reads "${label}", meant "${p.expect}"`);
    const item = p.item ? itemByKey.get(p.item)! : null;
    const done = ["In Stock", "Ready for QA", "In Spare Stock"].includes(computeStatus(st));
    const pid = fakeHex(`onshape:part:${partKey(p)}`, 4).toUpperCase();
    return {
      id: partId(p),
      systemId: p.sys ? systemId(p.sys) : null,
      robotId: p.sys || p.restock ? null : DEMO_ROBOT_ID,
      sourceDid: p.cots ? null : DID,
      sourceWid: p.cots ? null : fakeHex("onshape:wid"),
      sourceEid: p.cots ? null : fakeHex(`onshape:eid:${p.sys}`),
      sourceWvm: p.cots ? null : "w",
      onshapePartId: p.cots ? null : `J${pid}`,
      onshapeName: p.name,
      isManual: !!p.cots,
      partNumber: p.pn ?? null,
      classification: st.classification,
      material: item && !p.cots ? item.name : null,
      inventoryItemId: item ? itemId(item.key) : null,
      quantity: p.qty,
      process1: st.process1,
      addedProcesses: st.addedProcesses,
      qaHeld: st.qaHeld,
      cotsQa: st.cotsQa,
      doneProcess1: st.doneProcess1,
      designState: st.designState,
      fabFinishedAt: done && !p.cots ? ago(2, n) : null,
      priority: p.priority ?? "normal",
      deadline: p.deadline != null ? inDays(p.deadline) : null,
      designerName: p.designer ? memberName(p.designer) : null,
      note: p.note ?? null,
      estMinutes: p.est ?? null,
      cotsLinks: p.cots && item?.link ? [{ url: item.link }] : [],
      unitPrice: p.cots ? (item?.price ?? null) : null,
      cotsCategory: p.cots ? (item?.category ?? null) : null,
      orderQty: p.orderQty ?? null,
      cotsDeliveryDate: p.delivery != null ? inDays(p.delivery) : null,
      cotsInStockAt: p.cots && p.status === "In Stock" ? ago(3, n) : null,
      restock: !!p.restock,
      geometry: p.cots
        ? null
        : {
            onshapeMaterial: p.onshapeMat ?? (item?.category === "filament" ? item.specs?.material : "Aluminum - 6061"),
            ...(p.plate ? { shape: { kind: "plate" as const, t: p.plate } } : (stockShape(p, item) ?? {})),
          },
      lastModifiedAt: ago(n % 6, n),
      lastModifiedBy: memberId(p.designer ?? "noa"),
      createdAt: ago(45, n),
    };
  });
  if (wrong.length) throw new Error(`Statuses came out wrong:\n  ${wrong.join("\n  ")}`);
  await tx.insert(s.parts).values(rows);

  // A few history rows, so the part window's History and the dashboard's Recent actions show work.
  const history: (typeof s.partHistory.$inferInsert)[] = [];
  const visit = demoId("visit:1");
  for (const pn of ["1690-26-101-01", "1690-26-221-01", "1690-26-331-01"]) {
    const p = partByPn(pn);
    history.push({ id: demoId(`history:${pn}`), partId: partId(p), field: "designState", oldValue: "Not Started", newValue: "Released", memberId: memberId(p.designer!), via: "ui", batchId: demoId("history-batch:1"), visitId: visit, page: `/robots/${DEMO_ROBOT_ID}/systems/${systemId(p.sys!)}`, at: ago(0, 5) });
  }
  const shaft = partByPn("1690-26-321-01");
  history.push({ id: demoId("history:shaft-done"), partId: partId(shaft), field: "doneProcess1", oldValue: 0, newValue: 1, memberId: memberId("omer"), via: "ui", batchId: demoId("history-batch:2"), visitId: demoId("visit:2"), page: `/robots/${DEMO_ROBOT_ID}/fab`, at: ago(0, 2) });
  await tx.insert(s.partHistory).values(history);
}

// The Intake's BOM versions (record/bom-versions.ts): V1 the parts before version control, V2 and
// V3 two updates from Onshape. Each part points at its newest state, except the Pivot Bracket,
// held at V1 (its card says Outdated); the Roller Shaft was released at V2 and changed shape in V3
// (its Fab tag is red, "Update fab version"). Snapshots carry the parts' own values, so Revert
// only moves what the versions changed.
async function seedVersions(tx: Tx) {
  const sys = systemId("intake");
  const label = (n: number) => ({ mv: null, did: DID, sources: { [DID]: { versionId: fakeHex(`onshape:version:${n}`), name: `V${n} BOM release`, parts: 6, main: true } } });
  const versions = [
    { n: 1, seq: 0, name: null, days: 12 },
    { n: 2, seq: 1, name: "Longer rollers", days: 6 },
    { n: 3, seq: 2, name: "Side plates doubled, new hard stops", days: 1 },
  ];
  const vid = (n: number) => demoId(`version:intake:${n}`);
  const rid = (n: number, pn: string) => demoId(`part-version:intake:${n}:${pn}`);
  const sig = (pn: string, v: number) => fakeHex(`shape:${pn}:${v}`, 16);
  // Each part's states: the version it was made in and what changed from the one before.
  type State = { v: number; change: "baseline" | "added" | "modified"; qty?: number; sigV?: number; fields?: Record<string, { from: unknown; to: unknown }>; geometry?: boolean };
  const history: Record<string, State[]> = {
    "1690-26-201-01": [{ v: 1, change: "baseline", qty: 1 }, { v: 3, change: "modified", fields: { quantity: { from: 1, to: 2 } } }],
    "1690-26-201-03": [{ v: 1, change: "baseline", qty: 2 }, { v: 2, change: "modified", fields: { quantity: { from: 2, to: 4 } } }],
    "1690-26-201-02": [{ v: 1, change: "baseline" }],
    "1690-26-221-01": [{ v: 1, change: "baseline" }, { v: 2, change: "modified", sigV: 2, geometry: true }, { v: 3, change: "modified", sigV: 3, geometry: true }],
    "1690-26-221-02": [{ v: 2, change: "added" }],
    "1690-26-231-01": [{ v: 1, change: "baseline" }, { v: 3, change: "modified", sigV: 3, geometry: true }],
    "1690-26-231-02": [{ v: 3, change: "added" }],
    "1690-26-201-04": [{ v: 3, change: "added" }],
    "1690-26-221-04": [{ v: 3, change: "added" }],
    "1690-26-201-05": [{ v: 3, change: "added" }],
  };
  const held = "1690-26-231-01"; // stays on its V1 state: Outdated
  await tx.insert(s.systemVersions).values(
    versions.map((v) => ({
      id: vid(v.n),
      systemId: sys,
      state: "committed" as const,
      seq: v.seq,
      name: v.name,
      onshapeRef: label(v.n),
      changes: Object.entries(history).flatMap(([pn, states]) =>
        states
          .filter((st) => st.v === v.n && st.change !== "baseline")
          .map((st) => {
            const p = partByPn(pn);
            return { key: `${DID}:${fakeHex(`onshape:eid:${p.sys}`)}:${partOnshapeId(p)}:${p.name}`, partId: partId(p), change: st.change as "added" | "modified", name: p.name, partNumber: pn, fields: st.fields ?? {}, geometry: !!st.geometry };
          }),
      ),
      detectedAt: ago(v.days, 1),
      detectedBy: memberId("yael"),
      committedAt: ago(v.days),
      committedBy: memberId("yael"),
    })),
  );
  const rows: (typeof s.partVersions.$inferInsert)[] = [];
  for (const [pn, states] of Object.entries(history)) {
    const p = partByPn(pn);
    const st = partFields(p);
    let sigV = 1;
    let qty = p.qty;
    for (const at of states) {
      sigV = at.sigV ?? sigV;
      if (at.fields?.quantity) qty = at.fields.quantity.to as number;
      else if (at.qty) qty = at.qty;
      rows.push({
        id: rid(at.v, pn),
        versionId: vid(at.v),
        partId: partId(p),
        change: at.change,
        snapshot: {
          sourceDid: DID,
          sourceWid: fakeHex("onshape:wid"),
          sourceWvm: "w",
          sourceEid: fakeHex(`onshape:eid:${p.sys}`),
          onshapePartId: partOnshapeId(p),
          onshapeName: p.name,
          partNumber: pn,
          description: null,
          material: p.item ? itemName(p.item) : null,
          onshapeMaterial: p.onshapeMat ?? "Aluminum - 6061",
          quantity: qty,
          process1: st.process1,
          process2: st.addedProcesses[0]?.machine ?? null,
          sig: sig(pn, sigV),
        },
      });
    }
    const last = pn === held ? states[0] : states[states.length - 1];
    await tx
      .update(s.parts)
      .set({ versionRowId: rid(last.v, pn), shapeSig: sig(pn, pn === held ? 1 : sigV) })
      .where(eq(s.parts.id, partId(p)));
  }
  await tx.insert(s.partVersions).values(rows);
  await tx.update(s.systems).set({ currentVersionId: vid(3) }).where(eq(s.systems.id, sys));

  // The Roller Shaft went to Shop Fab at V2; V3 changed its shape since.
  const shaft = partByPn("1690-26-221-01");
  await tx
    .update(s.parts)
    .set({
      releasedVersionId: vid(2),
      releasedRowId: rid(2, shaft.pn!),
      releasedSnapshot: { name: shaft.name, quantity: shaft.qty, material: itemName(shaft.item!), thumbnailRev: null, shapeSig: sig(shaft.pn!, 2), studio: null, onshapePartId: partOnshapeId(shaft), flatPartId: null, versionLabel: "V2", versionName: "Longer rollers", status: "Released", at: ago(5).toISOString() },
    })
    .where(eq(s.parts.id, partId(shaft)));
  await tx.insert(s.partReleases).values({ id: demoId("release:roller-shaft"), partId: partId(shaft), versionId: vid(2), rowId: rid(2, shaft.pn!), status: "Released", memberId: memberId("yael"), at: ago(5) });
  // Its drawing, uploaded as a PDF (the part window's View drawing; locally the file isn't in R2).
  await tx.insert(s.partFiles).values({ id: demoId("file:roller-shaft-drawing"), partId: partId(shaft), type: "drawing", r2Key: `parts/${partId(shaft)}/files/roller-shaft.pdf`, filename: "Roller Shaft.pdf", contentType: "application/pdf", uploadedBy: memberId("yael"), uploadedAt: ago(5) });
}

async function seedFab(tx: Tx) {
  await tx.insert(s.partGroups).values(BATCHES.map((b, i) => ({ id: demoId(`batch:${b.key}`), robotId: DEMO_ROBOT_ID, name: b.name, color: b.color, machine: b.machine, printer: b.printer ?? null, madeBy: b.madeBy === "me" ? ME : b.madeBy ? memberName(b.madeBy) : null, createdAt: ago(1, i) })));
  await tx.insert(s.groupMembers).values(
    BATCHES.flatMap((b) =>
      b.parts.map((pn) => {
        const p = partByPn(pn);
        return { groupId: demoId(`batch:${b.key}`), partId: partId(p), keySnapshot: { did: DID, eid: fakeHex(`onshape:eid:${p.sys}`), partId: `J${fakeHex(`onshape:part:${partKey(p)}`, 4).toUpperCase()}`, name: p.name } };
      }),
    ),
  );
}

async function seedCots(tx: Tx) {
  // The Order List's REV cart holds the parts waiting to be ordered from REV.
  const cart = demoId("cart:rev");
  await tx.insert(s.cotsCarts).values({ id: cart, vendor: "revrobotics.com", createdBy: memberId("noa"), createdAt: ago(0, 6) });
  const inCart = PARTS.filter((p) => p.sys === "intake" && p.cots && p.status === "In Order List" && itemByKey.get(p.item!)?.link?.includes("revrobotics"));
  await tx.insert(s.cotsCartMembers).values(inCart.map((p) => ({ cartId: cart, partId: partId(p) })));
  // Past orders (COTS → Order History, and each item's Past orders).
  const orders = [
    { key: "kraken", qty: 8, days: 20 },
    { key: "colson", qty: 4, days: 6 },
    { key: "bearing", qty: 24, days: 12 },
    { key: "belt80", qty: 2, days: 1, routeOnly: true },
    { key: "neo550", qty: 4, days: 30 },
    { key: "dyneema", qty: 2, days: 15 },
  ];
  await tx.insert(s.cotsOrderHistory).values(
    orders.map((o) => {
      const it = itemByKey.get(o.key)!;
      return {
        id: demoId(`order:${o.key}`),
        inventoryItemId: itemId(o.key),
        name: it.name,
        quantity: o.qty,
        unitPrice: it.price ?? null,
        vendor: it.link ? new URL(it.link).hostname.replace(/^www\./, "") : null,
        productUrl: it.link ?? null,
        inRouteAt: ago(o.days + 5),
        arrivedAt: o.routeOnly ? null : ago(o.days),
        createdAt: ago(o.days + 6),
      };
    }),
  );
}

async function seedReviews(tx: Tx) {
  // To Review: material / process set by the site's rules and by a member's Claude.
  // One Suggest setup run (Intake's bumper and five Elevator parts, three of them for the laser)
  // and one member's Claude run (the Climber's hook and pad): AI review groups them by run.
  const rule = (pn: string, reason: string) => ({ pn, reason, source: "rule" as const, batch: "review-batch:rule", member: "yael", hours: 8 });
  const ai = (pn: string, reason: string) => ({ pn, reason, source: "ai" as const, batch: "review-batch:ai", member: "dana", hours: 4 });
  const reviews = [
    rule("1690-26-201-02", "Polycarbonate, flat and 3 mm thick"),
    rule("1690-26-501-01", "Aluminum - 6061, flat and 5 mm thick"),
    rule("1690-26-511-04", "Aluminum - 6061, flat and 3 mm thick"),
    rule("1690-26-501-03", "Polycarbonate, flat and 3 mm thick"),
    rule("1690-26-501-02", "PETG: printed at PCBWay"),
    rule("1690-26-511-01", "Aluminum - 6061, solid block 50×50×150 mm: milled on the CNC"),
    ai("1690-26-421-02", "A soft pad on the hook: printed in TPU"),
    ai("1690-26-421-01", "A hook milled from one block, so it takes the climb's load"),
  ];
  await tx.insert(s.partReviews).values(
    reviews.map((r) => {
      const p = partByPn(r.pn);
      return {
        partId: partId(p),
        source: r.source,
        reason: r.reason,
        changes: { material: { from: null, to: itemName(p.item!) }, process1: { from: null, to: p.p1 } },
        memberId: memberId(r.member),
        batchId: demoId(r.batch),
        aiName: r.source === "ai" ? "Claude Opus 5.5" : null,
        createdAt: ago(0, r.hours),
      };
    }),
  );
  await tx.insert(s.aiLogs).values([
    { id: demoId("ailog:1"), source: "ai", tool: "set_part_fields", memberId: memberId("dana"), batchId: demoId("review-batch:ai"), aiName: "Claude Opus 5.5", summary: "Suggested material and process for Hook and Hook Pad", parts: 2, createdAt: ago(0, 4) },
    { id: demoId("ailog:rule"), source: "rule", tool: "Suggest setup", memberId: memberId("yael"), batchId: demoId("review-batch:rule"), summary: "Set up 6 of 9 parts that had no material, processes or inventory item", parts: 6, createdAt: ago(0, 8) },
  ]);

  // CAD comments, one Design Review open.
  const review = demoId("design-review:1");
  await tx.insert(s.designReviews).values({ id: review, robotId: DEMO_ROBOT_ID, seq: 1, wholeRobot: true, state: "Pre-build review: frame, intake and shooter", startedBy: memberId("noa"), startedAt: ago(2) });
  const shooter = systemId("shooter");
  const comments = [
    { key: "hood", sys: shooter, author: "dana", body: "The hood plate is 2 mm from the flywheel at full travel. Give it at least 5 mm.", part: partByPn("1690-26-331-01"), state: "open" as const, dr: true, days: 1 },
    { key: "pockets", sys: shooter, author: "dana", body: "Pocket the side plates; we're 1.2 kg over the shooter's budget.", part: partByPn("1690-26-301-01"), state: "on_it" as const, onIt: "itai", dr: true, days: 2 },
    { key: "pivot", sys: systemId("intake"), author: "noa", body: "Can a hex key reach the pivot bolts with the bumpers on?", part: partByPn("1690-26-231-01"), state: "to_check" as const, done: "yael", dr: true, days: 3 },
    { key: "gusset", sys: shooter, author: "dana", body: "Round the gusset's inner corner; the old one cracked there.", part: partByPn("1690-26-301-02"), state: "to_check" as const, done: "itai", dr: true, days: 4 },
    { key: "bellypan", sys: systemId("drivetrain"), author: "dana", body: "Bellypan needs holes for the battery strap.", part: partByPn("1690-26-101-01"), state: "done" as const, done: "yael", approved: "dana", days: 9 },
    { key: "robot", sys: null, author: "noa", body: "Whole robot: check the frame perimeter after the bumper change.", part: null, state: "open" as const, dr: true, days: 0 },
    // On parts the CAD recordings' stand-in 3D model has (demoModel.ts), so they get 3D tags.
    { key: "rollers", sys: systemId("intake"), author: "noa", body: "The roller shafts flex at full speed. Can we go to 1/2\" hex?", part: partByPn("1690-26-221-01"), state: "open" as const, dr: true, days: 0.2 },
    { key: "rail", sys: systemId("drivetrain"), author: "dana", body: "Add bumper mounting holes every 150 mm on the front rail.", part: partByPn("1690-26-101-02"), state: "on_it" as const, onIt: "itai", dr: false, days: 1 },
  ];
  // Where each part sits in that model (assembly mm), for the tag.
  const sandbox = sandboxRobot("");
  const pinOf = (name: string) => {
    const at = sandbox.model.placements.find((p) => sandbox.names[p.k] === name)?.t;
    return at ? ([at[3] * 1000, at[7] * 1000, at[11] * 1000] as [number, number, number]) : null;
  };
  const pins: Record<string, string> = { rollers: "Intake roller standoff", rail: "Frame rail", bellypan: "Bellypan" };
  await tx.insert(s.reviewComments).values(
    comments.map((c) => ({
      id: demoId(`comment:${c.key}`),
      robotId: DEMO_ROBOT_ID,
      systemId: c.sys,
      authorId: memberId(c.author),
      body: c.body,
      partKey: c.part ? `${DID}:${fakeHex(`onshape:eid:${c.part.sys}`)}:J${fakeHex(`onshape:part:${partKey(c.part)}`, 4).toUpperCase()}` : null,
      partName: c.part?.name ?? null,
      state: c.state,
      onItAt: c.onIt ? ago(c.days - 0.5) : null,
      onItBy: c.onIt ? memberId(c.onIt) : null,
      doneAt: c.done ? ago(c.days - 1) : null,
      doneBy: c.done ? memberId(c.done) : null,
      approvedAt: c.approved ? ago(c.days - 2) : null,
      approvedBy: c.approved ? memberId(c.approved) : null,
      designReviewId: c.dr ? review : null,
      pin: pins[c.key] ? pinOf(pins[c.key]) : null,
      createdAt: ago(c.days, 3),
    })),
  );
  await tx.insert(s.reviewCommentReplies).values([
    { id: demoId("reply:pockets"), commentId: demoId("comment:pockets"), authorId: memberId("itai"), body: "On it, triangle pockets with 4 mm ribs.", createdAt: ago(1, 20) },
    { id: demoId("reply:hood"), commentId: demoId("comment:hood"), authorId: memberId("itai"), body: "Moving the hood pivot up 4 mm.", createdAt: ago(0, 10) },
  ]);
}

// CAD recordings (record/cad-*.ts, update-cad.ts…): the Intake's Onshape versions as the tree
// keeps them (its three BOM releases, then V4, a CAD change the BOM hasn't taken, with a
// sub-version from Update CAD), and changes waiting in Onshape for its Commit window.
async function seedCad(tx: Tx) {
  const sys = systemId("intake");
  const vid = (n: number) => fakeHex(`onshape:version:${n}`);
  const versions = [
    { id: vid(1), name: "V1 BOM release", createdAt: ago(12).toISOString(), creator: "Yael Cohen", description: null },
    { id: vid(2), name: "V2 BOM release", createdAt: ago(6).toISOString(), creator: "Yael Cohen", description: "Longer rollers" },
    { id: vid(3), name: "V3 BOM release", createdAt: ago(1).toISOString(), creator: "Yael Cohen", description: "Side plates doubled, new hard stops" },
    { id: vid(4), name: "V4", createdAt: ago(0, 20).toISOString(), creator: "Itai Mizrahi", description: "Roller guard" },
  ];
  await tx.insert(s.onshapeCache).values({ key: `doc-versions:${DID}`, payload: { versions }, fetchedAt: ago(0, 1) });
  // Its 3D model is on V3 (the last Update BOM with 3D views), so a robot version can keep it.
  await tx.update(s.systems).set({ modelRef: { wvm: "v", wvmid: vid(3) } }).where(eq(s.systems.id, sys));
  await tx.insert(s.cadUpdates).values({ id: demoId("cad-update:intake:v4v1"), systemId: sys, model: "final", did: DID, microversion: fakeHex("onshape:mv:v4v1"), parentVersionId: vid(4), label: "V4 v1", memberId: memberId("itai"), createdAt: ago(0, 6) });
  const key = (p: PartDef) => `${DID}:${fakeHex(`onshape:eid:${p.sys}`)}:${partOnshapeId(p)}:${p.name}`;
  const shaft = partByPn("1690-26-221-01");
  const plate = partByPn("1690-26-201-01");
  await tx.insert(s.systemVersions).values({
    id: demoId("version:intake:draft"),
    systemId: sys,
    state: "draft",
    name: null,
    onshapeRef: null,
    changes: [
      { key: key(shaft), partId: partId(shaft), change: "modified", name: shaft.name, partNumber: shaft.pn!, fields: {}, geometry: true },
      { key: key(plate), partId: partId(plate), change: "modified", name: plate.name, partNumber: plate.pn!, fields: { material: { from: "Aluminum - 6061", to: "Aluminum - 5052" } }, geometry: false },
      { key: `${DID}:${fakeHex("onshape:eid:intake")}:JGRD:Roller Guard`, partId: null, change: "added", name: "Roller Guard", partNumber: "1690-26-201-06", fields: {}, geometry: false },
    ],
    rows: null,
    detectedAt: ago(0, 2),
    detectedBy: memberId("itai"),
  });
}

async function seedAssembly(tx: Tx) {
  const dt = systemId("drivetrain");
  const sh = systemId("shooter");
  const it = systemId("intake");
  await tx.insert(s.assemblySubs).values([
    { systemId: dt, code: "11", name: "Swerve module" },
    { systemId: sh, code: "32", name: "Flywheel" },
    { systemId: sh, code: "33", name: "Hood" },
    { systemId: it, code: "22", name: "Rollers" },
  ]);
  const key = (pn: string) => {
    const p = partByPn(pn);
    return `${DID}:${fakeHex(`onshape:eid:${p.sys}`)}:J${fakeHex(`onshape:part:${partKey(p)}`, 4).toUpperCase()}`;
  };
  // A COTS part has no place in the 3D model: its key is its id (src/lib/data/assembly.ts).
  const cots = (sys: string, name: string) => `id:${partId(PARTS.find((p) => p.sys === sys && p.cots && p.name === name)!)}`;
  const steps = [
    { k: "m1", sys: dt, sub: "11", title: "Press the bearings into the module plates", body: "Two flanged bearings per plate, flange on the outside. Use the arbor press, not a hammer.", parts: [key("1690-26-111-01")], critical: false, tick: "omer" },
    { k: "m2", sys: dt, sub: "11", title: "Stack the spacers and bolt the plates together", body: "Four spacers per module, M5x12 with Loctite 243.", parts: [key("1690-26-111-02")], critical: true, tick: "maya" },
    { k: "m3", sys: dt, sub: "11", title: "Fit the wheel hub and wheel", body: "Slide the hub onto the hex shaft, then the Colson wheel.", parts: [key("1690-26-112-01")], critical: false },
    { k: "d1", sys: dt, sub: null, title: "Bolt the frame rails together", body: "Front rails first; check the frame is square (diagonals within 1 mm).", parts: [key("1690-26-101-02"), key("1690-26-101-03")], critical: true, tick: "omer" },
    { k: "d2", sys: dt, sub: null, kind: "sub" as const, ref: "11", title: "Mount the four swerve modules", body: "", parts: [], critical: false },
    { k: "d3", sys: dt, sub: null, title: "Rivet the bellypan", body: "3/16\" rivets every 80 mm.", parts: [key("1690-26-101-01")], critical: false },
    { k: "f1", sys: sh, sub: "32", title: "Mount the flywheel hubs on the shaft", body: "Hubs face out; leave 1 mm play.", parts: [key("1690-26-321-01"), key("1690-26-321-02")], critical: false },
    { k: "s1", sys: sh, sub: null, title: "Bolt the side plates to the gussets", body: "", parts: [key("1690-26-301-01"), key("1690-26-301-02")], critical: false },
    { k: "s2", sys: sh, sub: null, kind: "sub" as const, ref: "32", title: "Drop in the flywheel", body: "", parts: [], critical: true },
    // Intake (assembly tutorials): the Rollers sub-assembly (22) with five steps nobody ticked yet
    // (assembly-tick: "0/5"), placed first in the Intake's column; Sub-assembly 230 (the pivot) is
    // left unplaced (dashed, assembly-write/4 places it) and the Bumper Plate in no step (see-through
    // in the New step window). Parts the 3D stand-in has (demoModel.ts): side plate, cross bar,
    // roller shaft, bumper plate.
    { k: "r1", sys: it, sub: "22", title: "Cut the roller shafts to length", body: "Three 1/2\" hex shafts, 320 mm each.\nDeburr both ends.", parts: [key("1690-26-221-01")], critical: false },
    { k: "r2", sys: it, sub: "22", title: "Slide the spacers and wheels on", body: "Spacer, wheel, wheel, spacer: four compliant wheels per shaft.", parts: [key("1690-26-221-02"), cots("intake", '2" Compliant Wheel')], critical: false },
    { k: "r3", sys: it, sub: "22", title: "Fit the pulley on the top roller", body: "Pulley hub facing the side plate.", parts: [cots("intake", '36T HTD 5mm 9mm wide 1/2" Hex Pulley')], critical: false },
    { k: "r4", sys: it, sub: "22", title: "Mount the motor on the side plate", body: "NEO 550 on the left plate, SPARK MAX on the cross bar side.", parts: [key("1690-26-201-01"), cots("intake", "NEO 550"), cots("intake", "SPARK MAX Motor Controller")], critical: false },
    { k: "r5", sys: it, sub: "22", title: "Loop the belt and tension it", body: "It should twist a quarter turn, no more.", parts: [cots("intake", "HTD 5mm 80T 9mm wide Belt")], critical: true },
    { k: "i1", sys: it, sub: null, kind: "sub" as const, ref: "22", title: "Build the rollers", body: "", parts: [], critical: false },
    { k: "i2", sys: it, sub: null, title: "Bolt the side plates to the cross bar", body: "Gussets inside the frame, M5x12 SHCS.", parts: [key("1690-26-201-01"), key("1690-26-201-05"), key("1690-26-201-03")], critical: false },
  ];
  const position = new Map<string, number>();
  await tx.insert(s.assemblySteps).values(
    steps.map((st) => {
      const at = `${st.sys}:${st.sub}`;
      position.set(at, (position.get(at) ?? -1) + 1);
      return { id: demoId(`step:${st.k}`), systemId: st.sys, subCode: st.sub, position: position.get(at)!, kind: (st.kind ?? "step") as "step" | "sub", subRef: st.ref ?? null, title: st.title, body: st.body, critical: st.critical, partKeys: st.parts, createdBy: memberId("yael"), createdAt: ago(5) };
    }),
  );
  await tx.insert(s.assemblyTicks).values(steps.filter((st) => st.tick).map((st) => ({ stepId: demoId(`step:${st.k}`), memberId: memberId(st.tick!), doneAt: ago(1) })));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

// PC stations (pc-stations tutorial): the Build PC's three PCs on its room of the floor plan, the
// CAD PC's three on desks of the 360° Build area picture (its room's zone; the third desk is left
// empty for pc-stations/5), and the Scouting PC's two. Made-up names and parts.
type PcDef = { name?: string; gpu?: string; cpu?: string; ram?: string; note?: string; condition?: number; keyboard?: boolean; mouse?: boolean; x: number; y: number; pano?: [number, number] };
const STATION_PCS: Record<string, PcDef[]> = {
  build: [
    { name: "Build laptop", gpu: "Intel Iris Xe", cpu: "i5-1235U", ram: "16 GB", condition: 4, keyboard: true, mouse: true, note: "Battery lasts an hour", x: 320, y: 285 },
    // Nothing filled in yet: "PC 2" (pc-stations/4 names it and fills it in).
    { condition: 4, x: 352, y: 300 },
    { name: "Driver station", gpu: "Intel UHD", cpu: "i3-1115G4", ram: "8 GB", condition: 5, mouse: true, x: 384, y: 288 },
  ],
  cad: [
    { name: "CAD 1", gpu: "RTX 4070", cpu: "Ryzen 7 7700", ram: "32 GB", condition: 5, keyboard: true, mouse: true, note: "Onshape + rendering", x: 682, y: 412, pano: [0.38, 0.47] },
    { name: "CAD 2", gpu: "RTX 3060", cpu: "i7-12700", ram: "32 GB", condition: 4, keyboard: true, mouse: true, x: 734, y: 432, pano: [0.45, 0.47] },
    { name: "CAD 3", gpu: "GTX 1660", cpu: "i5-10400", ram: "16 GB", condition: 2, keyboard: true, note: "Slow with big assemblies", x: 702, y: 474, pano: [0.59, 0.47] },
  ],
  scouting: [
    { name: "Scouting tablet", condition: 4, x: 330, y: 362 },
    { condition: 3, x: 372, y: 378 },
  ],
};

async function seedStations(tx: Tx) {
  const stations = await tx.select({ id: s.inventoryItems.id, station: s.inventoryItems.station }).from(s.inventoryItems).where(sql`${s.inventoryItems.station} IS NOT NULL`);
  for (const st of stations) {
    const pcs = STATION_PCS[st.station!] ?? [];
    if (!pcs.length) continue;
    await tx.insert(s.inventoryDevices).values(
      pcs.map((pc, i) => ({
        id: demoId(`device:${st.station}:${i}`),
        itemId: st.id,
        x: pc.x,
        y: pc.y,
        panoX: pc.pano?.[0] ?? null,
        panoY: pc.pano?.[1] ?? null,
        keyboard: !!pc.keyboard,
        mouse: !!pc.mouse,
        name: pc.name ?? null,
        gpu: pc.gpu ?? null,
        cpu: pc.cpu ?? null,
        ram: pc.ram ?? null,
        note: pc.note ?? null,
        condition: pc.condition ?? null,
        position: i,
        createdAt: ago(20, -i),
      })),
    );
    await tx.execute(sql`UPDATE inventory_items SET in_stock = (SELECT count(*) FROM inventory_devices WHERE item_id = ${st.id}) WHERE id = ${st.id}`);
  }
}

// ---------- Team and admin tutorials (record/your-profile … recently-deleted) ----------

// The signed-in dev account (not a demo row): its connector links and its Claude's run on AI logs.
async function devMember(tx: Tx) {
  const email = process.env.DEV_LOGIN_EMAIL;
  if (!email) return null;
  const [row] = await tx.select({ id: s.members.id }).from(s.members).where(sql`lower(${s.members.email}) = lower(${email})`);
  return row?.id ?? null;
}

const hashOf = (name: string) => createHash("sha256").update(name).digest();

async function seedTeam(tx: Tx) {
  const dev = await devMember(tx);
  // An invite link from a few days ago nobody used yet (manage-members/2 revokes it). Goes with Noa.
  await tx.insert(s.invites).values({ token: hashOf("demo-invite:old").subarray(0, 18).toString("base64url"), createdBy: memberId("noa"), expiresAt: new Date(NOW + 4 * DAY), createdAt: ago(3) });

  // Connector links on the dev account's Profile (use-from-claude/6 revokes the old one). The
  // hashes match no token anyone has.
  if (dev)
    await tx.insert(s.mcpTokens).values([
      { id: demoId("mcp-token:old"), memberId: dev, tokenHash: hashOf("demo-mcp-token:old").toString("hex"), label: "Old laptop", lastUsedAt: ago(41), createdAt: ago(75) },
      { id: demoId("mcp-token:shop"), memberId: dev, tokenHash: hashOf("demo-mcp-token:shop").toString("hex"), label: "Shop PC", lastUsedAt: ago(0, 5), createdAt: ago(20) },
    ]);

  await seedAiLogs(tx, dev);
  await seedTrash(tx);
  await seedBackups(tx);
}

// AI logs (ai-logs, use-from-claude/5): what each run changed, as part_history of its batch. Newest
// first: the dev account's Claude setting the Intake plates' material; Dana's Claude and Yael's
// Suggest setup (seedReviews, their parts wait in AI review); Itai's Claude setting up the hood
// plates and the 5 mm plate's season need; an older run of his that was reverted. Every "to" value
// is what the part holds now, so Revert change finds them unchanged.
async function seedAiLogs(tx: Tx, dev: string | null) {
  const rows: (typeof s.partHistory.$inferInsert)[] = [];
  const set = (batch: string, member: string | null, via: "ui" | "mcp", at: Date, pn: string, field: string, from: unknown, to: unknown) =>
    rows.push({ id: demoId(`history:${batch}:${pn}:${field}`), partId: partId(partByPn(pn)), field, oldValue: from, newValue: to, memberId: member, via, batchId: demoId(batch), at });
  const setup = (batch: string, member: string, via: "ui" | "mcp", at: Date, pn: string) => {
    const p = partByPn(pn);
    set(batch, member, via, at, pn, "material", null, itemName(p.item!));
    set(batch, member, via, new Date(at.getTime() + 1000), pn, "process1", null, p.p1!);
  };

  const you = dev ?? memberId("noa");
  for (const pn of ["1690-26-201-01", "1690-26-201-03"]) set("ai-batch:intake", you, "mcp", ago(0, 0.3), pn, "material", null, itemName(partByPn(pn).item!));
  for (const pn of ["1690-26-421-01", "1690-26-421-02"]) setup("review-batch:ai", memberId("dana"), "mcp", ago(0, 4), pn);
  for (const pn of ["1690-26-201-02", "1690-26-501-01", "1690-26-511-04", "1690-26-501-03", "1690-26-501-02", "1690-26-511-01"]) setup("review-batch:rule", memberId("yael"), "ui", ago(0, 8), pn);
  for (const pn of ["1690-26-331-01", "1690-26-332-01"]) setup("ai-batch:hood", memberId("itai"), "mcp", ago(1, 2), pn);
  // Reverted: Process 1 moved to the Markforged and back (the undo is a batch of its own).
  for (const pn of ["1690-26-341-01", "1690-26-341-02"]) {
    set("ai-batch:printer", memberId("itai"), "mcp", ago(2, 3), pn, "process1", "3d-bambu", "3d-markforged");
    set("ai-batch:printer-undo", memberId("itai"), "ui", ago(2, 1), pn, "process1", "3d-markforged", "3d-bambu");
  }
  await tx.insert(s.partHistory).values(rows);
  await tx.insert(s.inventoryItemHistory).values({ id: demoId("item-history:al5:need"), itemId: itemId("al5"), field: "seasonNeed", oldValue: 2, newValue: 3, memberId: memberId("itai"), via: "mcp", aiName: "Claude Opus 5.5", batchId: demoId("ai-batch:hood"), at: ago(1, 2) });
  await tx.insert(s.aiLogs).values([
    { id: demoId("ailog:intake"), source: "ai", tool: "update_parts", memberId: you, batchId: demoId("ai-batch:intake"), aiName: "Claude Opus 5.5", summary: "Changed material on 2 parts", parts: 2, createdAt: ago(0, 0.3) },
    { id: demoId("ailog:hood"), source: "ai", tool: "set_up_parts", memberId: memberId("itai"), batchId: demoId("ai-batch:hood"), aiName: "Claude Opus 5.5", summary: "Set up 2 parts: hood plates cut from 5 mm 6061 at Beth El; one more plate for the season", parts: 2, createdAt: ago(1, 2) },
    { id: demoId("ailog:printer"), source: "ai", tool: "update_parts", memberId: memberId("itai"), batchId: demoId("ai-batch:printer"), aiName: "Claude Opus 5.5", summary: "Changed process1 on 2 parts", parts: 2, revertedAt: ago(2, 1), createdAt: ago(2, 3) },
  ]);
}

// Recently deleted (recently-deleted/2, /3): a system and an inventory item, deleted the way
// deleteToTrash (src/lib/trash.ts) keeps them: the row and every row that went with it, as the
// app reads them, parent first. Made, read back, deleted, and kept in deleted_records.
async function seedTrash(tx: Tx) {
  const sys = demoId("system:turret");
  await tx.insert(s.systems).values({ id: sys, robotId: DEMO_ROBOT_ID, name: "Turret", createdAt: ago(40) });
  const turret = [
    { key: "ring", pn: "1690-26-601-01", name: "Turret Ring Plate", qty: 1, item: "al5" },
    { key: "gear", pn: "1690-26-601-02", name: "Turret Drive Gear", qty: 1, item: "pla" },
    { key: "stop", pn: "1690-26-601-03", name: "Turret Hard Stop", qty: 2, item: "al3" },
  ];
  await tx.insert(s.parts).values(
    turret.map((p, i) => ({
      id: demoId(`part:turret:${p.key}`),
      systemId: sys,
      partNumber: p.pn,
      onshapeName: p.name,
      classification: "inhouse" as const,
      material: itemName(p.item),
      inventoryItemId: itemId(p.item),
      quantity: p.qty,
      process1: p.item === "pla" ? "3d-bambu" : "laser",
      designerName: memberName("itai"),
      createdAt: ago(38, i),
    })),
  );
  await tx.insert(s.partHistory).values(
    turret.map((p) => ({ id: demoId(`history:turret:${p.key}`), partId: demoId(`part:turret:${p.key}`), field: "quantity", oldValue: 1, newValue: p.qty, memberId: memberId("itai"), via: "ui" as const, batchId: demoId("history-batch:turret"), at: ago(10) })),
  );
  const parts = await tx.select().from(s.parts).where(eq(s.parts.systemId, sys));
  const system = {
    tables: [
      { table: "systems", rows: await tx.select().from(s.systems).where(eq(s.systems.id, sys)) },
      { table: "parts", rows: parts },
      { table: "part_history", rows: await tx.select().from(s.partHistory).where(inArray(s.partHistory.partId, parts.map((p) => p.id))) },
    ],
    links: [],
  };
  await tx.delete(s.systems).where(eq(s.systems.id, sys));

  const item = demoId("item:omni");
  await tx.insert(s.inventoryItems).values({ id: item, name: '3" Omni Wheel', category: "wheels", specs: { type: "Omni", diameter: '3"', bore: HEX }, inStock: 4, locationId: placeId("spares-shelf"), price: 14, seasonTag: "2027", createdAt: ago(60) });
  await tx.insert(s.inventoryMoves).values([
    { id: demoId("move:omni:in"), itemId: item, delta: 8, reason: "received", memberId: memberId("omer"), via: "ui", at: ago(60) },
    { id: demoId("move:omni:used"), itemId: item, delta: -4, reason: "used", memberId: memberId("maya"), via: "ui", at: ago(30) },
  ]);
  const omni = {
    tables: [
      { table: "inventory_items", rows: await tx.select().from(s.inventoryItems).where(eq(s.inventoryItems.id, item)) },
      { table: "inventory_moves", rows: await tx.select().from(s.inventoryMoves).where(eq(s.inventoryMoves.itemId, item)) },
    ],
    links: [],
  };
  await tx.delete(s.inventoryItems).where(eq(s.inventoryItems.id, item));

  await tx.insert(s.deletedRecords).values([
    { id: demoId("trash:turret"), kind: "system", label: "Turret", rows: system as unknown as schema.DeletedRows, deletedBy: memberId("noa"), deletedAt: ago(2, 5) },
    { id: demoId("trash:omni"), kind: "item", label: '3" Omni Wheel', rows: omni as unknown as schema.DeletedRows, deletedBy: memberId("omer"), deletedAt: ago(0, 7) },
  ]);
}

// Settings → Backups (backups-restore/1, /3): the nightly copies' index rows. There's no file
// behind them (R2 is unset locally), so they only list; their size ends in 690 bytes so the wipe
// finds exactly these.
async function seedBackups(tx: Tx) {
  const rows: (typeof s.storedFiles.$inferInsert)[] = [];
  const today = new Date(NOW);
  today.setUTCHours(6, 0, 0, 0); // the daily keep-alive's backup, 06:00 UTC
  for (let d = 0; d < 10; d++) {
    const at = new Date(today.getTime() - d * DAY + ((d * 7) % 5) * 1000);
    if (at.getTime() > NOW) continue;
    rows.push({ key: `backups/orbitparts-${at.toISOString().slice(0, 10)}.json.gz`, bytes: (1_860 - d * 9) * 1000 + 690, kind: "backup", createdAt: at });
  }
  await tx.insert(s.storedFiles).values(rows);
}
