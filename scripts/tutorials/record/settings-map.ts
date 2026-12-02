import type { Page } from "playwright-core";
import { clips, DEMO_IDS, type Point, type Tape } from "../api";
import { robotsPanel } from "../inventory";
import { localSql } from "../team";

// settings-map/2 (Add picture) uploads the photo to R2, which isn't set up locally: not recorded.
// The other clips work on the seed's zones: the Machine room (a picture of a tool cabinet with
// nothing pinned, and no outline yet) and the 360° Build area (a doorway with no door pinned).
const PLAN = "main svg.touch-none";
const zoneButton = (name: string) => `main button[aria-pressed]:has-text("${name}")`;
const PICTURE = "main div.relative.inline-block:has(> img)";

// Floor-plan units (config/workshopMap.ts) to the screen.
const onPlan = (page: Page, pts: [number, number][]) =>
  page.evaluate(
    ({ sel, pts }) => {
      const svg = document.querySelector(sel) as SVGSVGElement;
      const m = svg.getScreenCTM()!;
      return pts.map(([x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(m);
        return { x: p.x, y: p.y };
      });
    },
    { sel: PLAN, pts },
  );
// A spot on the zone's picture (0..1 of it) on the screen.
const onPicture = async (t: Tape, x: number, y: number): Promise<Point> => {
  const b = (await t.page.locator(`${PICTURE} > img`).boundingBox())!;
  return { x: b.x + b.width * x, y: b.y + b.height * y };
};
const pick = async (page: Page, name: string) => {
  await page.locator(zoneButton(name)).click();
  await page.waitForTimeout(500);
};

export default clips([
  {
    id: "settings-map/1",
    viewport: "pc",
    shot: "PC. Settings → Map: click + Draw a zone, click four corners on an empty part of the floor plan, click Finish; the new zone appears, picked. Drag one corner to reshape it.",
    start: "/settings?tab=map",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await pick(page, "Hardware drawers");
    },
    run: async (t) => {
      const before = await t.page.locator(`${PLAN} g[data-zone]`).evaluateAll((gs) => gs.map((g) => g.getAttribute("data-zone")));
      try {
        // The PC room (חדר פיסי) has no zone yet.
        const [centre] = await onPlan(t.page, [[355, 370]]);
        await t.wheel(centre, -360, { caption: "Scroll to zoom in" });
        await t.click('main button:text-is("+ Draw a zone")', "+ Draw a zone");
        const corners = await onPlan(t.page, [[300, 342], [396, 338], [406, 392], [312, 402]]);
        for (const [i, c] of corners.entries()) await t.click(c, i === 0 ? "Click its corners, one by one" : undefined);
        await t.click('main button:text-is("Finish")', "Finish");
        await t.waitFor(`${PLAN} g.cursor-move [data-corner]`);
        await t.caption("The new zone, picked");
        await t.wait(1600);
        const id = await t.page.locator(`${PLAN} g.cursor-move`).getAttribute("data-zone");
        if (!id || before.includes(id)) throw new Error("No new zone picked");
        const corner = `${PLAN} [data-corner="${id}:2"]`;
        await t.drag(corner, { dx: 40, dy: 10 }, { caption: "Drag a corner to reshape it", ms: 900 });
        await t.wait(1800);
      } finally {
        // The zone drawn here goes again (made-up, nothing in it).
        await localSql("DELETE FROM inventory_locations WHERE parent_id IS NULL AND NOT (id::text = ANY($1)) AND name LIKE 'Zone %'", [before]);
      }
    },
  },
  {
    id: "settings-map/3",
    viewport: "pc",
    shot: "PC. On the zone's picture: pick Drawer, tap the top drawer; a tag appears; drag its corners to fit; pick Shelf and tap a shelf. Tap the first tag, then Delete.",
    start: "/settings?tab=map",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await pick(page, "Machine room");
      await page.locator(PICTURE).scrollIntoViewIfNeeded();
    },
    run: async (t) => {
      await t.zoom(PICTURE, { scale: 1.25 });
      await t.click('main button[aria-pressed]:text-is("Drawer")', "Pick Drawer");
      await t.click(await onPicture(t, 0.3, 0.3), "Tap the top drawer");
      await t.waitFor(`${PICTURE} [data-corner="nw"]`);
      await t.caption("A tag appears");
      await t.wait(900);
      await t.drag(`${PICTURE} [data-corner="nw"]`, await onPicture(t, 0.135, 0.258), { caption: "Drag its corners to fit the drawer", ms: 800 });
      await t.drag(`${PICTURE} [data-corner="se"]`, await onPicture(t, 0.465, 0.342), { ms: 800 });
      await t.wait(800);
      await t.click('main button[aria-pressed]:text-is("Shelf")', "Now Shelf…");
      await t.click(await onPicture(t, 0.72, 0.33), "…and tap the shelf");
      await t.wait(1200);
      await t.click(await onPicture(t, 0.3, 0.3), "Tap the first tag…");
      await t.wait(600);
      await t.unzoom();
      await t.click('main button:text-is("Delete")', "…then Delete");
      await t.wait(1600);
    },
  },
  {
    id: "settings-map/4",
    viewport: "pc",
    shot: "PC. On a 360° zone: pick Zone, tap the doorway in the picture; in the picked tag's Leads to box pick “Machine room”.",
    start: "/settings?tab=map",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await pick(page, "Build area");
      await page.locator(PICTURE).scrollIntoViewIfNeeded();
    },
    run: async (t) => {
      await t.caption("A 360° picture: a fourth kind, Zone");
      await t.zoom('main button[aria-pressed]:text-is("Zone")', { scale: 1.5 });
      await t.click('main button[aria-pressed]:text-is("Zone")', "Pick Zone");
      await t.unzoom();
      await t.zoom(await onPicture(t, 0.1, 0.5), { scale: 1.6 });
      await t.click(await onPicture(t, 0.06, 0.55), "Tap the doorway");
      await t.waitFor('main select[aria-label="The zone this door leads to"]');
      await t.unzoom();
      await t.select('main select[aria-label="The zone this door leads to"]', DEMO_IDS.place("machine"), "Leads to: Machine room");
      await t.zoom('main select[aria-label="The zone this door leads to"]', { scale: 1.5 });
      await t.caption("On the map, tapping it walks there");
      await t.wait(2400);
    },
  },
  {
    id: "settings-map/5",
    viewport: "pc",
    shot: "PC. Under the floor plan, click a zone button marked · not drawn, click + Draw a zone and draw its outline; it is no longer marked.",
    start: "/settings?tab=map",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await pick(page, "Hardware drawers");
    },
    run: async (t) => {
      await t.zoom(zoneButton("Machine room"), { scale: 1.6 });
      await t.click(zoneButton("Machine room"), "A zone marked · not drawn");
      await t.wait(800);
      await t.unzoom();
      // The CNC room (סנס): the machine room's place on the plan.
      const [centre] = await onPlan(t.page, [[470, 236]]);
      await t.wheel(centre, -420);
      await t.click('main button:text-is("+ Draw a zone")', "+ Draw a zone");
      const corners = await onPlan(t.page, [[451, 205], [479, 200], [492, 266], [466, 268]]);
      for (const [i, c] of corners.entries()) await t.click(c, i === 0 ? "Draw its outline" : undefined);
      await t.click('main button:text-is("Finish")', "Finish");
      await t.page.locator(`${zoneButton("Machine room")}:has-text("not drawn")`).waitFor({ state: "detached" });
      await t.caption("On the map now: no longer marked");
      await t.zoom(zoneButton("Machine room"), { scale: 1.6 });
      await t.wait(2400);
    },
  },
  {
    id: "settings-map/6",
    viewport: "pc",
    shot: "PC. Scroll to System drawers; in Intake's Ready for QA cell pick a drawer; the cell shows its tag.",
    start: "/settings?tab=map",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      const row = 'main tr:has(td:has-text("Demo Bot · Intake"))';
      await t.scrollTo(row);
      await t.caption("System drawers: one row per system");
      await t.zoom(row, { scale: 1.3 });
      await t.wait(1200);
      await t.click(`${row} td >> nth=1 >> button`, "Intake, Ready for QA: pick its drawer");
      await t.unzoom();
      await t.waitFor('dialog[open] [aria-label="Shop map"]');
      await t.wait(1200);
      await t.click(`dialog[open] [data-zone="${DEMO_IDS.place("hardware")}"]`, "The zone…");
      await t.wait(1800);
      await t.click(`dialog[open] [data-spot="${DEMO_IDS.place("drawer-qa")}"]`, "…the drawer");
      await t.page.locator("dialog[open]").waitFor({ state: "detached" }).catch(() => {});
      await t.waitFor(`${row} td >> nth=1 >> button:has-text("Drawer")`);
      await t.zoom(`${row} td >> nth=1`, { scale: 1.6 });
      await t.caption("Intake's parts Ready for QA wait there");
      await t.wait(2400);
    },
  },
]);
