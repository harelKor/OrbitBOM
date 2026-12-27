"use client";

import { Suspense, useState } from "react";
import { InventoryPopupProvider } from "@/components/inventory/InventoryPopup";
import { InventoryView } from "@/components/inventory/InventoryView";
import { ScanButton } from "@/components/inventory/ScanButton";
import { ScanFound } from "@/components/inventory/scan/ScanFound";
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
    // A gear seen face on, for the tooth counter.
    const gear = Object.assign(document.createElement("canvas"), { width: 420, height: 420 });
    const d = gear.getContext("2d")!;
    d.translate(210, 210);
    d.fillStyle = "#2b2d33";
    d.beginPath();
    for (let i = 0; i < 36 * 4; i++) {
      const r = i % 4 === 1 || i % 4 === 2 ? 200 : 178;
      const a = ((i + 0.5) / (36 * 4)) * 2 * Math.PI;
      d.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    d.fill();
    d.globalCompositeOperation = "destination-out";
    d.beginPath();
    for (let i = 0; i < 6; i++) d.lineTo(36 * Math.cos((i * Math.PI) / 3), 36 * Math.sin((i * Math.PI) / 3));
    d.fill();
    const draw = (t: number) => {
      const name = shown.name;
      let img = pictures.get(name);
      if (!img && name) {
        img = new Image();
        img.src = name === "36T" ? gear.toDataURL() : `/categories/${name}.png`;
        pictures.set(name, img);
      }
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
      setTimeout(() => draw(performance.now()), 33);
    };
    draw(0);
    return c.captureStream(30);
  };
}
const shown = { name: "motors" };
const PARTS = ["motors", "gears", "bearings", "wheels", "belts", "pulleys", "sprockets", "sensors", "controllers", "chain", "36T"];

const SHELF = [...PARTS.slice(0, -1).map((p, i) => ({ ...item(1, p, 5), id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`, thumbUrl: `/categories/${p}.png` })), ...[36, 36, 40].map((teeth, i) => ({ ...item(1, `${["WCP", "TTB", "WCP"][i]} spur gear ${teeth}T`, 4), id: `00000000-0000-4000-8000-00000000020${i}`, category: "gears", categorySet: "gears", specs: { teeth: String(teeth) }, thumbUrl: null }))] as unknown as Item[];

// Scan with a picture for a camera: pick what it's shown.
function TryScan() {
  const [part, setPart] = useState(shown.name);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ScanButton items={SHELF} categories={CATS} locations={[]} onCode={() => {}} onNew={() => {}} />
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
