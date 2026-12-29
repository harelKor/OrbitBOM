"use client";

import { Suspense, useEffect, useState } from "react";
import { InventoryPopupProvider } from "@/components/inventory/InventoryPopup";
import { InventoryView } from "@/components/inventory/InventoryView";
import { ScanAnywhereButton } from "@/components/scan/ScanAnywhereButton";
import { ScanButton } from "@/components/inventory/ScanButton";
import { PLATES, plateCards, plateLooks, platePicture } from "./plates";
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
  for (let i = 0; i < 6; i++) d.lineTo(36 * Math.cos((i * Math.PI) / 3), 36 * Math.sin((i * Math.PI) / 3));
  d.fill();
  return c.toDataURL();
}
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production" && window.location.pathname === "/dev/scan") {
  const real = window.fetch;
  // Scan's looks stay in the page, so the item pictures are read here once a visit.
  const looks = new Map<string, unknown>();
  const answer = (o: object) => Promise.resolve(new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } }));
  window.fetch = (input, init) => {
    const url = String(input);
    if (url.includes("/api/inventory/looks")) {
      if (init?.method !== "POST") return answer({ items: [...looks.values()] });
      const body = JSON.parse(String(init.body)) as { pictures?: { itemId: string }[] };
      body.pictures?.forEach((p) => looks.set(p.itemId, { ...p, learned: [] }));
      return answer({ saved: 1 });
    }
    if (url.includes("/api/inventory/shelf")) return answer({ items: shelf(), categories: DEFAULT_CATEGORIES, locations: [] });
    if (url.includes("/api/parts/found")) return answer({ parts: plateCards((new URL(url, window.location.href).searchParams.get("ids") ?? "").split(",")) });
    if (url.includes("/api/parts/looks")) return init?.method === "POST" ? answer({ saved: 1 }) : plateLooks(url.includes("old=1")).then(answer);
    if (url.includes("/api/inventory/recognize")) return answer({ look: null });
    return url.includes("takeOptions") ? Promise.resolve(new Response(JSON.stringify(OPTIONS), { headers: { "content-type": "application/json" } })) : real(input, init);
  };
  // No camera in the desktop app's browser: a part on a bench, held by a hand that shakes.
  window.scanCamera = async () => {
    const c = Object.assign(document.createElement("canvas"), { width: 960, height: 720 });
    const g = c.getContext("2d")!;
    const bench = Object.assign(document.createElement("canvas"), { width: 960, height: 720 });
    const b = bench.getContext("2d")!;
    b.fillStyle = "#8a6a48";
    b.fillRect(0, 0, 960, 720);
    for (let i = 0; i < 900; i++) {
      b.fillStyle = `rgba(${i % 2 ? "40,25,10" : "230,190,140"},${0.03 + (i % 7) * 0.01})`;
      b.fillRect((i * 397) % 960, (i * 211) % 720, 60 + ((i * 31) % 240), 1 + (i % 3));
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
    const draw = (t: number) => {
      const [name, beside] = shown.name.split(" and ");
      const img = pictureOf(name);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(bench, Math.sin(t / 900) * 5 - 6, Math.cos(t / 700) * 5 - 6, 972, 732);
      if (img?.naturalWidth) {
        g.translate(520 + Math.sin(t / 800) * 14, 350 + Math.cos(t / 950) * 12);
        g.rotate(0.45 + Math.sin(t / 1500) * 0.06);
        const s = 400 / Math.max(img.naturalWidth, img.naturalHeight);
        g.shadowColor = "rgba(0,0,0,.5)";
        g.shadowBlur = 30;
        g.shadowOffsetY = 14;
        g.drawImage(img, (-img.naturalWidth * s) / 2, (-img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
        g.shadowColor = "transparent";
      }
      const other = beside && pictureOf(beside);
      if (other && other.naturalWidth) {
        g.setTransform(1, 0, 0, 1, 40 + Math.sin(t / 800) * 14, 60 + Math.cos(t / 950) * 12);
        g.drawImage(other, 0, 0, 210, (210 * other.naturalHeight) / other.naturalWidth);
      }
      setTimeout(() => draw(performance.now()), 33);
    };
    draw(0);
    return c.captureStream(30);
  };
}
const shown = { name: "44T" };
const PARTS = ["44T", "54T", "36T", "47T", "54T and 36T", "wheels", "motors", "bearings", "belts", "pulleys", "sprockets", "sensors", "chain", ...PLATES.map((p) => p.name)];

// Harel's own case (2026-12-28): the 54T has a picture, the 44T has none, and it's the 44T that's shown.
const own = (n: number, category: string, name: string, specs: Record<string, string>, thumbUrl: string | null = null) => ({ ...item(1, name, 4), id: `00000000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`, category, categorySet: category, specs, thumbUrl }) as unknown as Item;
const shelf = () => [
  own(1, "gears", "54T Spur Gear 20DP (1/2\" Hex)", { teeth: "54", bore: '1/2" Hex' }, gearPicture(54)),
  own(2, "gears", "44T Spur Gear 20DP (1/2\" Hex)", { teeth: "44", bore: '1/2" Hex' }),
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
  const [read, setRead] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- its pictures are drawn in the browser
    setItems(shelf());
    void plateLooks().then(() => setRead(true));
  }, []);
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ScanButton items={items} categories={DEFAULT_CATEGORIES as unknown as InvCategory[]} locations={[]} onCode={() => {}} onNew={() => {}} />
      <ScanAnywhereButton className="btn min-h-11" />
      <span className="text-xs text-muted">{read ? "Plates read" : "Reading the plates…"}</span>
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
