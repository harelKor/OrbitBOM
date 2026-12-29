// Made-up plates of a made-up robot for the sandbox: as pictures for its camera, and read from all round by
// the same code that reads a robot's 3D meshes (components/viewer/partLooks.ts).
import { look, openEye } from "@/components/inventory/scan/eye";
import type { PartSet } from "@/components/scan/partFinder";
import type { FoundPart } from "@/lib/data/partLooks";
import type { Mesh } from "@/lib/model/mesh";
import { packViews, type ShapeLooks } from "@/lib/recognize/parts";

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
const box = (p: Plate) => ({ w: Math.max(...p.outline.map((q) => q[0])), h: Math.max(...p.outline.map((q) => q[1])) });

export function platePicture(name: string, colour = "#c9ccd2"): string | null {
  const p = PLATES.find((x) => x.name === name);
  if (!p) return null;
  const { w, h } = box(p);
  const c = Object.assign(document.createElement("canvas"), { width: w * 3, height: h * 3 });
  const g = c.getContext("2d")!;
  g.scale(3, 3);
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
let read: Promise<ShapeLooks[]> | null = null;
export async function plateLooks(old = false): Promise<PartSet> {
  const shapes = await (read ??= readPlates());
  const mine = PLATES.flatMap((p, i) => (isOld(i) === old ? [{ id: idOf(i), shape: String(i).repeat(16), robotId: ROBOTS[Number(old)].id, itemId: p.itemId ?? null }] : []));
  return { robots: [{ ...ROBOTS[Number(old)], shapes: mine.length * (old ? 2 : 1), unread: old ? mine.length : 0 }], parts: mine, shapes: shapes.filter((s) => mine.some((p) => p.shape === s.shape)) };
}

// Kept for the tab, so a reload scans as the app does: with the shapes read long before.
const KEPT = "dev-scan-plates";
async function readPlates(): Promise<ShapeLooks[]> {
  const kept = sessionStorage.getItem(KEPT);
  if (kept) return JSON.parse(kept) as ShapeLooks[];
  const THREE = await import("three");
  const { createShapeDrawer } = await import("@/components/viewer/partLooks");
  const drawer = createShapeDrawer();
  openEye();
  const shapes: ShapeLooks[] = [];
  for (const [n, p] of PLATES.entries()) {
    const s = new THREE.Shape(p.outline.map(([x, y]) => new THREE.Vector2(x / 1000, y / 1000)));
    for (const [x, y, r] of p.holes) s.holes.push(new THREE.Path().absarc(x / 1000, y / 1000, r / 1000, 0, Math.PI * 2, true) as InstanceType<typeof THREE.Path>);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: false, curveSegments: 24 });
    const positions = g.getAttribute("position").array as Float32Array;
    const drawn = drawer.draw([{ positions, indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i) } as unknown as Mesh]);
    const views = [];
    for (let k = 0; k < 24; k += 8) {
      const eight = drawn!.views.slice(k, k + 8);
      let seen = await look(eight.map((v) => v.slice()));
      while (!seen) {
        await new Promise((r) => setTimeout(r, 300)); // the eye is still opening
        seen = await look(eight.map((v) => v.slice()));
      }
      views.push(...seen.vecs);
    }
    shapes.push({ shape: String(n).repeat(16), size: drawn!.size, looks: packViews(views), learned: [] });
  }
  drawer.dispose();
  sessionStorage.setItem(KEPT, JSON.stringify(shapes));
  return shapes;
}

export const plateCards = (ids: string[]): FoundPart[] =>
  ids.flatMap((id) => {
    const i = PLATES.findIndex((_, n) => idOf(n) === id);
    return i < 0 ? [] : [{ id, name: PLATES[i].name, thumbUrl: platePicture(PLATES[i].name, "#8d94a3"), itemId: null, systemId: "s", system: "Arm", robotId: ROBOTS[Number(isOld(i))].id, robot: ROBOTS[Number(isOld(i))].name, status: "In Stock", statusLabel: "In Stock", quantity: 2, place: "drawer", placeLabel: "Arm Drawer", belongs: null }];
  });
