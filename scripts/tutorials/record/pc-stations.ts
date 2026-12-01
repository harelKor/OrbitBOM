import type { Page } from "playwright-core";
import { clips, type Point, type Tape } from "../api";
import { freshInventory, WIN } from "../inventory";

// The three PC stations are fixed items (config/stations.ts): found by name, not by a demo id.
const station = (name: string) => `main [data-item]:has(button[title="${name}"])`;
const PAGE = "/inventory/c/computers-devices";
// The station's floor plan or 360° view: the box its Reset button sits in.
const VIEW = `${WIN} div.touch-none:has(> button:has-text("Reset"))`;
const card = (name: string) => `${WIN} li:has(button[aria-label="Show ${name} on the map"])`;

const openStation = async (page: Page, name: string) => {
  await page.locator(`${station(name)} .thumb-well`).click();
  await page.locator(VIEW).waitFor();
  await page.waitForTimeout(1200);
};
// A spot in the view: fx / fy are shares of its box.
const at = async (t: Tape, fx: number, fy: number): Promise<Point> => {
  const b = (await t.page.locator(VIEW).boundingBox())!;
  return { x: b.x + b.width * fx, y: b.y + b.height * fy };
};

export default clips([
  {
    id: "pc-stations/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Inventory: tap Shop & Machining Tools, then Computers & Devices; tap the Build PC card (“3 PCs”); the window opens on the room with three PC icons and three cards below.",
    start: "/inventory",
    warm: [PAGE],
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      const group = 'main button:has-text("Shop & Machining Tools")';
      await t.scrollTo(group);
      await t.click(group, "Shop & Machining Tools");
      await t.click(`main a[href="${PAGE}"]`, "Computers & Devices");
      await t.waitFor(station("Build PC"));
      await t.zoom(station("Build PC"), { scale: 1.3 });
      await t.caption("A station: how many PCs it has");
      await t.wait(1400);
      await t.unzoom();
      await t.click(`${station("Build PC")} .thumb-well`, "Tap the Build PC");
      await t.waitFor(VIEW);
      await t.caption("Its room, a PC icon for each PC");
      await t.wait(1800);
      await t.scrollTo(card("PC 2"));
      await t.caption("A card for every PC");
      await t.wait(2000);
    },
  },
  {
    id: "pc-stations/2",
    viewport: "phone",
    shot: "Phone. In the Build PC window, drag the floor plan, pinch in, tap Reset. Then open the CAD PC: the 360° cage photo with PC icons on the desks; drag to look around; tap Reset view.",
    start: PAGE,
    prepare: async ({ page }) => {
      await freshInventory(page);
      await openStation(page, "Build PC");
    },
    run: async (t) => {
      await t.drag(await at(t, 0.3, 0.75), { dx: 90, dy: -40 }, { ms: 900, caption: "Drag to move around" });
      await t.wait(600);
      await t.pinch(await at(t, 0.5, 0.5), 1.8, { ms: 900, caption: "Pinch to zoom" });
      await t.wait(800);
      await t.click(`${VIEW} button:has-text("Reset")`, "Reset: back to the room");
      await t.wait(1400);
      await t.click(`${WIN} button[aria-label="Close"]`);
      await t.click(`${station("CAD PC")} .thumb-well`, "The CAD PC: a 360° room");
      await t.waitFor(`${VIEW} button[aria-label="CAD 2"]`);
      await t.caption("Each icon sits on its computer");
      await t.wait(1800);
      await t.drag(await at(t, 0.7, 0.4), { dx: -200 }, { ms: 1200, caption: "Drag to look around" });
      await t.wait(1000);
      await t.click(`${VIEW} button:has-text("Reset view")`, "Reset view: facing the PCs");
      await t.wait(2000);
    },
  },
  {
    id: "pc-stations/3",
    viewport: "phone",
    shot: "Phone. In the CAD PC window, tap a card's PC icon at its left; the view turns to that computer and its icon pulses; tap the icon; the menu shows GPU, CPU, RAM and the note.",
    start: PAGE,
    prepare: async ({ page }) => {
      await freshInventory(page);
      await openStation(page, "CAD PC");
    },
    run: async (t) => {
      const show = `${WIN} button[aria-label="Show CAD 3 on the map"]`;
      await t.scrollTo(show);
      await t.click(show, "The PC icon on a card");
      await t.scrollTo(VIEW);
      await t.caption("The view turns to it; it pulses");
      await t.wait(2000);
      await t.click(`${VIEW} button[aria-label="CAD 3"]`, "Tap the icon");
      await t.caption("GPU, CPU, RAM and its note");
      await t.wait(2600);
    },
  },
  {
    id: "pc-stations/4",
    viewport: "phone",
    shot: "Phone. On PC 2's card: tap the pencil, type “Scouting laptop”, Enter; slide Condition to 2 (the icon turns orange); tap the GPU chip and type RTX 3060; tap + Note and type “Fan is loud”.",
    start: PAGE,
    captionAt: "top",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await openStation(page, "Build PC");
    },
    run: async (t) => {
      const pc = card("PC 2");
      await t.scrollTo(pc);
      await t.click(`${pc} button[aria-label="Rename PC 2"]`, "The pencil: its name");
      await t.type(`${pc} input[aria-label="PC name"]`, "Scouting laptop", "Scouting laptop");
      await t.press("Enter");
      const named = card("Scouting laptop");
      await t.wait(900);
      const slider = `${named} input[type="range"]`;
      const b = (await t.page.locator(slider).boundingBox())!;
      // 1 … 5 across the slider; it's on 4.
      const x = (v: number) => b.x + 8 + ((v - 1) / 4) * (b.width - 16);
      await t.drag({ x: x(4), y: b.y + b.height / 2 }, { x: x(2), y: b.y + b.height / 2 }, { ms: 900, caption: "Condition: slide it to 2" });
      await t.wait(1200);
      await t.click(`${named} button[aria-label="Add GPU"]`, "Tap GPU");
      await t.type(`${named} input[placeholder="e.g. RTX 3060"]`, "RTX 3060", "RTX 3060");
      await t.press("Enter");
      await t.click(`${named} button[aria-label="Add note"]`, "+ Note");
      await t.type(`${named} textarea[aria-label="Note"]`, "Fan is loud", "Fan is loud");
      await t.click(`${WIN} h2`);
      await t.scrollTo(VIEW);
      await t.caption("The icon took its colour");
      await t.wait(2200);
    },
  },
  {
    id: "pc-stations/5",
    viewport: "phone",
    shot: "Phone. In the CAD PC window, tap + Add PC; a new icon appears below the others; drag it onto an empty desk in the photo; then tap ✕ on another PC's card and confirm Delete; the count goes down.",
    start: PAGE,
    captionAt: "top",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await openStation(page, "CAD PC");
    },
    run: async (t) => {
      await t.click(`${WIN} button:has-text("+ Add PC")`, "+ Add PC");
      const added = `${VIEW} button[aria-label="PC 4"]`;
      await t.waitFor(added);
      await t.caption("A new one waits below the others");
      await t.wait(1400);
      // The empty desk: between CAD 2 and CAD 3 (seed.ts: desks at 0.38, 0.45, 0.52, 0.59).
      const two = (await t.page.locator(`${VIEW} button[aria-label="CAD 2"]`).boundingBox())!;
      const three = (await t.page.locator(`${VIEW} button[aria-label="CAD 3"]`).boundingBox())!;
      const desk = { x: (two.x + three.x + two.width) / 2, y: two.y + two.height / 2 };
      await t.drag(added, desk, { ms: 1200, caption: "Drag it onto its desk" });
      await t.wait(1200);
      const old = card("CAD 3");
      await t.scrollTo(old);
      await t.click(`${old} button[aria-label="Delete CAD 3"]`, "✕ removes a PC");
      const ask = 'dialog[open]:has(h2:has-text("Delete CAD 3?"))';
      await t.click(`${ask} button.btn-danger`, "Delete");
      await t.scrollTo(`${WIN} button:has-text("+ Add PC")`);
      await t.caption("The count follows");
      await t.wait(2200);
    },
  },
]);
