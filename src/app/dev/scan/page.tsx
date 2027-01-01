"use client";

import { Suspense, useEffect, useState } from "react";
import { InventoryPopupProvider } from "@/components/inventory/InventoryPopup";
import { InventoryView } from "@/components/inventory/InventoryView";
import { ScanAnywhereButton } from "@/components/scan/ScanAnywhereButton";
import { ScanButton } from "@/components/inventory/ScanButton";
import { PLATES, plateCards, plateMeshes, platePicture, plateShapes, PX } from "./plates";
import { BLACK, CELLS, CODES, MAT_COLOUR, MATS } from "@/lib/scan/mat";
import { ScanFound } from "@/components/inventory/scan/ScanFound";
import { DEFAULT_CATEGORIES } from "@/config/inventory";
import type { InvCategory, Item } from "@/components/inventory/types";
import { MaterialColorsProvider } from "@/components/shell/MaterialColors";
import { ModeProvider } from "@/components/shell/ModeContext";

// A category page's heading with Move and Delete, Scan's list of what it found and the Take window, on
// made-up items: local dev has no sign-in here, so nothing saves. Development only.
const CATS = [{ id: "motors", label: "Motors", noun: "Motor", group: "cots", sheet: false, fields: [], image: null, imageUrl: "/categories/motors.png" },
  { id: "gears", label: "Gears", noun: "Gear", group: "cots", sheet: false, fields: [{ id: "teeth", label: "Teeth", kind: "number" }], image: null, imageUrl: "/categories/gears.png" }] as unknown as InvCategory[];
const item = (n: number, name: string, inStock: number, over = {}) =>
  ({ id: `00000000-0000-4000-8000-00000000000${n}`, name, category: "motors", categorySet: "motors", specs: {}, inStock, sheet: false, station: null, usage: null, openOrder: null, cotsLinks: [], variants: [], pieces: [], locationId: null, conditionId: null, price: null, note: null, seasonNeed: null, seasonTag: "2027", thumbUrl: "/categories/motors.png", lent: null, borrowed: null, createdAt: new Date("2026-12-27"), ...over }) as unknown as Item;
const ITEMS = [
  item(1, "Kraken X60", 19, { usage: { need: 4, total: 4, covered: 4, parts: [{ status: "In Stock", quantity: 4 }] } }),
  item(2, "Kraken X44 with a long name that needs two lines on a phone", 6, { price: 219 }),
  item(3, "NEO Vortex", 0),
];
const OPTIONS = { robot: { id: "r", name: "Prototypes", prototypes: true, project: false, systems: [{ id: "s1", name: "Intake" }, { id: "s2", name: "Shooter" }] }, lends: [{ id: "l1", name: "5654", use: false }, { id: "l2", name: "School open day", use: true }] };
// A gear seen face on, for the tooth counter.
function gearPicture(teeth: number, colour = "#2b2d33") {
  const c = Object.assign(document.createElement("canvas"), { width: 420, height: 420 });
  const d = c.getContext("2d")!;
  const root = 200 * (1 - 4.5 / (teeth + 2));
  d.translate(210, 210);
  d.fillStyle = colour;
  d.beginPath();
  for (let i = 0; i < teeth; i++)
    for (const [at, r] of [[0.02, root], [0.2, (root + 200) / 2], [0.36, 200], [0.64, 200], [0.8, (root + 200) / 2], [0.98, root]]) {
      const a = ((i + at) / teeth) * 2 * Math.PI;
      d.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
  d.fill();
  d.globalCompositeOperation = "destination-out";
  d.beginPath();
  for (let i = 0; i < 6; i++) d.lineTo((2309 / (teeth + 2)) * Math.cos((i * Math.PI) / 3), (2309 / (teeth + 2)) * Math.sin((i * Math.PI) / 3)); // 1/2" hex
  d.fill();
  return c.toDataURL();
}
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production" && window.location.pathname === "/dev/scan") {
  const real = window.fetch;
  const answer = (o: object) => Promise.resolve(new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } }));
  window.fetch = (input, init) => {
    const url = String(input);
    if (url.includes("/api/inventory/shelf")) return answer({ items: shelf(), categories: DEFAULT_CATEGORIES, locations: [] });
    if (url.includes("/api/parts/found")) return answer({ parts: plateCards((new URL(url, window.location.href).searchParams.get("ids") ?? "").split(",")) });
    if (url.includes("/api/parts/shapes/meshes")) return plateMeshes((new URL(url, window.location.href).searchParams.get("s") ?? "").split(",")).then(answer);
    if (url.includes("/api/parts/shapes")) return plateShapes(url.includes("old=1")).then(answer);
    if (url.includes("/api/scans")) {
      const { photo, ...kept } = JSON.parse(String(init?.body)) as { photo?: string };
      console.log("scan kept", JSON.stringify(kept), photo?.length);
      return answer({ id: "00000000-0000-4000-8000-000000000600" });
    }
    if (url.includes("/api/inventory/recognize")) return answer({ look: shown.name === "motors" && !shown.photo ? { part: "Brushless motor", toothed: false, category: "motors", must: {}, lean: {}, text: "", itemIds: [], like: {} } : null });
    return url.includes("takeOptions") ? Promise.resolve(new Response(JSON.stringify(OPTIONS), { headers: { "content-type": "application/json" } })) : real(input, init);
  };
  // No camera in the desktop app's browser: a part on a bench or on the mat, held by a hand that shakes; or a photo.
  window.scanCamera = async () => {
    const c = Object.assign(document.createElement("canvas"), { width: 1920, height: 1080 });
    const g = c.getContext("2d")!;
    const bench = Object.assign(document.createElement("canvas"), { width: 1960, height: 1120 });
    const b = bench.getContext("2d")!;
    b.fillStyle = "#8a6a48";
    b.fillRect(0, 0, 1960, 1120);
    for (let i = 0; i < 900; i++) {
      b.fillStyle = `rgba(${i % 2 ? "40,25,10" : "230,190,140"},${0.03 + (i % 7) * 0.01})`;
      b.fillRect((i * 797) % 1960, (i * 411) % 1120, 60 + ((i * 31) % 240), 1 + (i % 3));
    }
    const pictures = new Map<string, HTMLImageElement>();
    const pictureOf = (name: string) => {
      let img = pictures.get(name);
      if (!img && name) {
        img = new Image();
        img.src = /^\d+T$/.test(name) ? gearPicture(parseInt(name)) : platePicture(name) ?? `/categories/${name}.png`;
        pictures.set(name, img);
      }
      return img;
    };
    const mat = matPicture();
    const draw = (t: number) => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      const sway = [Math.sin(t / 900) * 3, Math.cos(t / 700) * 3];
      if (shown.photo) g.drawImage(shown.photo, 0, 0, 1920, 1080);
      else {
        const { name } = shown;
        const img = pictureOf(name);
        const plate = PLATES.some((p) => p.name === name);
        g.drawImage(bench, sway[0] - 20, sway[1] - 20);
        // On the mat everything has its real size: 5 px to a mm.
        if (shown.mat) g.drawImage(mat, 217 + sway[0], 15 + sway[1], 297 * MAT_PX, 210 * MAT_PX);
        if (img?.naturalWidth) {
          g.translate(217 + 150 * MAT_PX + sway[0], 15 + 92 * MAT_PX + sway[1]);
          g.rotate(0.45);
          const wide = shown.mat && plate ? (img.naturalWidth / PX) * MAT_PX : shown.mat && /^\d+T$/.test(name) ? (((parseInt(name) + 2) * 25.4) / 20) * MAT_PX * (420 / 400) : 620;
          const s = wide / img.naturalWidth;
          if (!shown.mat) {
            g.shadowColor = "rgba(0,0,0,.5)";
            g.shadowBlur = 30;
            g.shadowOffsetY = 14;
          }
          const lay = () => g.drawImage(img, (-img.naturalWidth * s) / 2, (-img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
          lay();
          // A gear is half an inch thick, and its top is nearer the camera 30 cm above.
          if (shown.mat && !plate)
            for (const h of [4, 8, 12.7]) {
              const k = 298 / (298 - h);
              const m = g.getTransform();
              g.setTransform(m.a * k, m.b * k, m.c * k, m.d * k, 960 + (m.e - 960) * k, 540 + (m.f - 540) * k);
              lay();
              g.setTransform(m);
            }
          g.shadowColor = "transparent";
        }
      }
      setTimeout(() => draw(performance.now()), 33);
    };
    draw(0);
    return c.captureStream(30);
  };
}
const MAT_PX = 5;
// The A4 mat as it's printed (lib/scan/mat.ts).
function matPicture() {
  const m = MATS[0];
  const s = 6;
  const c = Object.assign(document.createElement("canvas"), { width: m.w * s, height: m.h * s });
  const g = c.getContext("2d")!;
  g.scale(s, s);
  g.fillStyle = MAT_COLOUR;
  g.fillRect(0, 0, m.w, m.h);
  m.at.forEach(([x, y], n) => {
    g.fillStyle = "#fff";
    g.fillRect(x, y, m.tag, m.tag);
    const side = m.tag * BLACK;
    const o = (m.tag - side) / 2;
    g.fillStyle = "#000";
    g.fillRect(x + o, y + o, side, side);
    g.fillStyle = "#fff";
    const cell = side / CELLS;
    [...CODES[m.first + n]].forEach((bit, i) => bit === "1" && g.fillRect(x + o + cell * (1 + (i % 6)) - 0.02, y + o + cell * (1 + Math.floor(i / 6)) - 0.02, cell + 0.04, cell + 0.04));
  });
  g.fillStyle = "#fff";
  g.fillRect(m.line.x, m.line.y, m.line.w, m.line.h);
  return c;
}
const shown: { name: string; mat: boolean; photo: HTMLImageElement | null } = { name: "44T", mat: true, photo: null };
const PARTS = ["44T", "54T", "36T", "47T", "wheels", "motors", "bearings", ...PLATES.map((p) => p.name)];

// Harel's own case (2026-12-28): the 54T has a picture, the 44T has none, and it's the 44T that's shown.
const own = (n: number, category: string, name: string, specs: Record<string, string>, thumbUrl: string | null = null) => ({ ...item(1, name, 4), id: `00000000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`, category, categorySet: category, specs, thumbUrl }) as unknown as Item;
const shelf = () => [
  own(1, "gears", "54T Spur Gear 20DP (1/2\" Hex)", { teeth: "54", dp: "20 DP", bore: '1/2" Hex' }, gearPicture(54)),
  own(2, "gears", "44T Spur Gear 20DP (1/2\" Hex)", { teeth: "44", dp: "20 DP", bore: '1/2" Hex' }),
  own(3, "gears", "44T Spur Gear 20DP (1.125\" Bearing)", {}),
  own(4, "gears", "36T Spur Gear 20DP (1/2\" Hex)", { teeth: "36", bore: '1/2" Hex' }),
  own(5, "sprockets", "36T #25 Sprocket (1/2\" Hex)", { teeth: "36", bore: '1/2" Hex' }),
  own(6, "gears", "48T Spur Gear 20DP (1/2\" Hex)", { teeth: "48", bore: '1/2" Hex' }),
  own(7, "wheels", '4" Compliant Wheel (1/2" Hex, 35A)', { type: "Compliant", diameter: '4"', durometer: "35A" }),
  own(8, "wheels", '2" Compliant Wheel (1/2" Hex, 40A)', { type: "Compliant", diameter: '2"', durometer: "40A" }),
  own(9, "wheels", '4" Stealth Wheel (1/2" Hex)', { type: "Stealth", diameter: '4"' }, "/categories/wheels.png"),
  own(40, "electronics", "Bearing plate from a shop", {}),
  ...["motors", "bearings", "belts", "pulleys", "sensors", "chain"].map((p, i) => own(20 + i, p, p, {}, `/categories/${p}.png`)),
];

// Scan with a picture for a camera: pick what it's shown.
function TryScan() {
  const [part, setPart] = useState(shown.name);
  const [items, setItems] = useState<Item[]>([]);
  const [mat, setMat] = useState(shown.mat);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- its pictures are drawn in the browser
    setItems(shelf());
  }, []);
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ScanButton items={items} categories={DEFAULT_CATEGORIES as unknown as InvCategory[]} locations={[]} onCode={() => {}} onNew={() => {}} />
      <ScanAnywhereButton className="btn min-h-11" />
      <button type="button" className={mat ? "btn-primary" : "btn"} onClick={() => setMat((shown.mat = !mat))}>
        On the mat
      </button>
      <input
        type="file"
        accept="image/*"
        aria-label="A photo for the camera"
        onChange={(e) => {
          const file = e.target.files?.[0];
          shown.photo = file ? Object.assign(new Image(), { src: URL.createObjectURL(file) }) : null;
        }}
      />
      {["", ...PARTS].map((p) => (
        <button key={p} type="button" className={p === part ? "btn-primary" : "btn"} onClick={() => setPart((shown.name = p))}>
          {p || "nothing"}
        </button>
      ))}
    </div>
  );
}

export default function DevScan() {
  if (process.env.NODE_ENV === "production") return null;
  return (
    <ModeProvider initial="edit" isAdmin>
      <MaterialColorsProvider initial={{}} stamp={1}>
        <InventoryPopupProvider>
          <main className="min-h-screen space-y-6 bg-ink p-4">
            <TryScan />
            <div className="max-w-md">
              <ScanFound title="Brushless motor" note="It looks like one of these" photo={null} items={ITEMS} categories={CATS} locations={[]} onOpenItem={() => {}} onAgain={() => {}} onNone={() => {}} onDone={() => {}} />
            </div>
            <div className="space-y-4">
              <h1 className="display pr-48 text-3xl sm:pr-72 text-accent">Motors</h1>
              <Suspense>
                <InventoryView items={ITEMS} categories={CATS} groups={[]} locations={[]} conditions={[]} scope={{ kind: "category", id: "motors" }} />
              </Suspense>
            </div>
          </main>
        </InventoryPopupProvider>
      </MaterialColorsProvider>
    </ModeProvider>
  );
}
