// Made-up plates of a made-up robot for the sandbox: as pictures for its camera, and their shapes read by the same code
// that reads a robot's 3D meshes (lib/scan/shape.ts).
import type { PartSet } from "@/components/scan/partFinder";
import type { FoundPart } from "@/lib/data/partShapes";

type P = [number, number];
type Plate = { name: string; outline: P[]; holes: [number, number, number][]; itemId?: string }; // mm; a hole: centre and radius
export const BOUGHT = "00000000-0000-4000-8000-000000000340"; // the bearing plate is a bought part: an item with no picture
export const PLATES: Plate[] = [
  { name: "L bracket", outline: [[0, 0], [160, 0], [160, 45], [45, 45], [45, 120], [0, 120]], holes: [[22, 22, 9], [140, 22, 5], [100, 22, 5], [22, 100, 5]] },
  { name: "Triangle gusset", outline: [[0, 0], [130, 0], [130, 15], [15, 130], [0, 130]], holes: [[15, 15, 5], [110, 12, 5], [12, 110, 5], [40, 40, 16]] },
  { name: "Long bar", outline: [[0, 0], [240, 0], [240, 28], [0, 28]], holes: [[14, 14, 5], [80, 14, 5], [160, 14, 5], [226, 14, 5]] },
  { name: "Bearing plate", outline: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [[50, 50, 27], [12, 12, 4], [88, 12, 4], [12, 88, 4], [88, 88, 4]], itemId: BOUGHT },
  { name: "Side plate", outline: [[0, 0], [200, 0], [230, 60], [150, 130], [40, 130]], holes: [[60, 40, 22], [150, 60, 28], [70, 105, 5], [200, 40, 5]] },
];
export const PX = 3; // a plate's picture, px to a mm
const box = (p: Plate) => ({ w: Math.max(...p.outline.map((q) => q[0])), h: Math.max(...p.outline.map((q) => q[1])) });

export function platePicture(name: string, colour = "#c9ccd2"): string | null {
  const p = PLATES.find((x) => x.name === name);
  if (!p) return null;
  const { w, h } = box(p);
  const c = Object.assign(document.createElement("canvas"), { width: w * PX, height: h * PX });
  const g = c.getContext("2d")!;
  g.scale(PX, PX);
  g.fillStyle = colour;
  g.beginPath();
  p.outline.forEach(([x, y]) => g.lineTo(x, h - y));
  g.closePath();
  for (const [x, y, r] of p.holes) {
    g.moveTo(x + r, h - y);
    g.arc(x, h - y, r, 0, 7, true);
  }
  g.fill("evenodd");
  return c.toDataURL();
}

const idOf = (i: number) => `00000000-0000-4000-8000-0000000004${String(i).padStart(2, "0")}`;
// The last two plates are of a robot in the Old folder, half of it not read yet.
const ROBOTS = [{ id: "00000000-0000-4000-8000-000000000500", name: "Robot B" }, { id: "00000000-0000-4000-8000-000000000501", name: "Last year" }];
const isOld = (i: number) => i > 2;
type Read = PartSet["shapes"][number] & { mesh: string };
let read: Promise<Read[]> | null = null;
export async function plateShapes(old = false): Promise<PartSet> {
  const shapes = await (read ??= readPlates());
  const mine = PLATES.flatMap((p, i) => (isOld(i) === old ? [{ id: idOf(i), shape: String(i).repeat(16), robotId: ROBOTS[Number(old)].id, itemId: p.itemId ?? null }] : []));
  return { robots: [{ ...ROBOTS[Number(old)], shapes: mine.length * (old ? 2 : 1), unread: old ? mine.length : 0 }], parts: mine, shapes: shapes.filter((s) => mine.some((p) => p.shape === s.shape)).map(({ shape, poses, skin }) => ({ shape, poses, skin })) };
}
export const plateMeshes = async (asked: string[]) => ({ meshes: (await (read ??= readPlates())).filter((s) => asked.includes(s.shape)).map(({ shape, mesh }) => ({ shape, mesh })) });

async function readPlates(): Promise<Read[]> {
  const THREE = await import("three");
  const { packMesh, packSkin, readShape } = await import("@/lib/scan/shape");
  return PLATES.map((p, n) => {
    const s = new THREE.Shape(p.outline.map(([x, y]) => new THREE.Vector2(x / 1000, y / 1000)));
    for (const [x, y, r] of p.holes) s.holes.push(new THREE.Path().absarc(x / 1000, y / 1000, r / 1000, 0, Math.PI * 2, true) as InstanceType<typeof THREE.Path>);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: false, curveSegments: 24 });
    const positions = g.getAttribute("position").array as Float32Array;
    const shape = readShape([{ positions, indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i) }])!;
    return { shape: String(n).repeat(16), poses: shape.poses, skin: packSkin(shape.skin), mesh: packMesh(shape.mesh) };
  });
}

export const plateCards = (ids: string[]): FoundPart[] =>
  ids.flatMap((id) => {
    const i = PLATES.findIndex((_, n) => idOf(n) === id);
    return i < 0 ? [] : [{ id, name: PLATES[i].name, thumbUrl: platePicture(PLATES[i].name, "#8d94a3"), itemId: null, systemId: "s", system: "Arm", robotId: ROBOTS[Number(isOld(i))].id, robot: ROBOTS[Number(isOld(i))].name, status: "In Stock", statusLabel: "In Stock", quantity: 2, place: "drawer", placeLabel: "Arm Drawer", belongs: null }];
  });
