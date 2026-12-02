import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { robotsPanel } from "../inventory";
import { demoId } from "../local";
import { localSql } from "../team";

// The clips build one new category, Pneumatics, step by step. Each clip's prepare first puts it in
// the state the clip before left it in (so a clip can be recorded again on its own); the seed's
// wipe removes it (and its demo item) again.
const DRAWER = DEMO_IDS.place("drawer-nuts");
const STROKE = { id: "field", label: "Stroke (mm)", kind: "number" };
const TYPE = { id: "field-2", label: "Type", kind: "options", options: ["Single acting", "Double acting"] };
const STAGES = {
  added: { noun: "Pneumatic", group: "hardware", place: null, fields: [] as object[] },
  named: { noun: "Cylinder", group: "cots", place: DRAWER, fields: [] as object[] },
  fields: { noun: "Cylinder", group: "cots", place: DRAWER, fields: [STROKE, TYPE] },
  // Type moved first (it then works as the sub-type); the stroke goes in the name as "50mm".
  ordered: { noun: "Cylinder", group: "cots", place: DRAWER, fields: [TYPE, { ...STROKE, name: " {}mm" }] },
};
const CYLINDER = demoId("item:cylinder");

async function pneumatics(page: Page, stage: keyof typeof STAGES) {
  const s = STAGES[stage];
  await localSql(
    `INSERT INTO inventory_categories (id, label, noun, "group", position, fields, default_location_id)
     VALUES ('pneumatics', 'Pneumatics', $1, $2, (SELECT count(*) FROM inventory_categories), $3::jsonb, $4)
     ON CONFLICT (id) DO UPDATE SET label = 'Pneumatics', noun = $1, "group" = $2, fields = $3::jsonb, default_location_id = $4`,
    [s.noun, s.group, JSON.stringify(s.fields), s.place],
  );
  if (stage === "fields" || stage === "ordered")
    // One cylinder on the shelf, named the way its fields build the name once clip 4 is done.
    await localSql(
      `INSERT INTO inventory_items (id, name, category, specs, in_stock, location_id, condition_id, season_tag)
       VALUES ($1, '50mm Double acting Cylinder', 'pneumatics', $2::jsonb, 4, $3, (SELECT id FROM inventory_conditions WHERE label = 'New'), '2027')
       ON CONFLICT (id) DO NOTHING`,
      [CYLINDER, JSON.stringify({ field: "50", "field-2": "Double acting" }), DRAWER],
    );
  await page.reload({ waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  // Pick it in the editor (its group opened).
  const group = s.group === "cots" ? "COTS & Motion" : "Hardware & Assembly";
  const toggle = page.locator(`main button[aria-expanded]:has-text("${group}")`);
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await page.locator('main button:text-is("Pneumatics")').click();
  await page.waitForTimeout(400);
}

const EDITOR = "main div.panel:has(span.label:text-is('Ends the item name'))";

export default clips([
  {
    id: "settings-categories/1",
    viewport: "pc",
    shot: "PC. As an admin in Edit: ☰ → Settings (Inventory categories tab). Open COTS & Motion, click Gears; the editor shows below. Then type “Pneumatics” in New category and click Add.",
    start: "/",
    warm: ["/settings"],
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click('aside a[href="/settings"]', "Settings, at the bottom of the left panel");
      await t.waitFor('main button[role="tab"][aria-selected="true"]:text-is("Inventory categories")');
      await t.caption("Inventory categories, in five groups");
      await t.wait(1200);
      await t.click('main button:text-is("Gears")', "COTS & Motion is open: click Gears");
      await t.waitFor(`${EDITOR} input[value="Gears"]`);
      await t.scrollTo(EDITOR);
      await t.caption("Its editor shows below");
      await t.wait(1800);
      await t.scrollTo('main input[placeholder="New category"]');
      await t.type('main input[placeholder="New category"]', "Pneumatics", "A new one: type its name");
      await t.click('main form:has(input[placeholder="New category"]) button:text-is("Add")', "Add");
      await t.waitFor(`${EDITOR} input[value="Pneumatics"]`);
      await t.caption("Added to Hardware & Assembly, and picked");
      await t.zoom('main button:text-is("Pneumatics")', { scale: 1.5 });
      await t.wait(2400);
    },
  },
  {
    id: "settings-categories/2",
    viewport: "pc",
    shot: "PC. In the Pneumatics category: set Ends the item name to “Cylinder”, pick Group Hardware & Assembly → COTS & Motion, open Place for new items and pick a drawer; Saved shows top right.",
    start: "/settings",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await pneumatics(page, "added");
    },
    run: async (t) => {
      await t.scrollTo(EDITOR);
      await t.type(`${EDITOR} label:has(span:text-is("Ends the item name")) input`, "Cylinder", "Ends the item name: Cylinder", { replace: true });
      await t.select(`${EDITOR} label:has(span:text-is("Group")) select`, "cots", "Group: COTS & Motion");
      await t.wait(800);
      await t.click(`${EDITOR} button[aria-label="Place on the shop map"]`, "Place for new items: on the map");
      await t.waitFor('dialog[open] [aria-label="Shop map"]');
      await t.wait(1200);
      await t.click(`dialog[open] [data-zone="${DEMO_IDS.place("hardware")}"]`, "Its zone…");
      await t.wait(1800);
      await t.click(`dialog[open] [data-spot="${DRAWER}"]`, "…and the drawer");
      await t.wait(900);
      await t.waitFor('main span:text-is("Saved")');
      await t.caption("Saved");
      await t.zoom('main span:text-is("Saved")', { scale: 1.6 });
      await t.wait(2000);
    },
  },
  {
    id: "settings-categories/3",
    viewport: "pc",
    shot: "PC. In Pneumatics: click + Add field, rename it “Stroke (mm)”, Kind Number; add another “Type”, Kind Options, type “Single acting” Enter, “Double acting” Enter.",
    start: "/settings",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await pneumatics(page, "named");
    },
    run: async (t) => {
      const last = (what: string) => `${EDITOR} ${what} >> nth=-1`;
      await t.scrollTo(`${EDITOR} button:text-is("+ Add field")`);
      await t.click(`${EDITOR} button:text-is("+ Add field")`, "+ Add field");
      await t.type(last('input[aria-label="Field name"]'), "Stroke (mm)", "Name it", { replace: true });
      await t.select(last('select[aria-label="Kind"]'), "number", "Kind: Number");
      await t.wait(600);
      await t.click(`${EDITOR} button:text-is("+ Add field")`, "Another one");
      await t.type(last('input[aria-label="Field name"]'), "Type", "Type…", { replace: true });
      await t.select(last('select[aria-label="Kind"]'), "options", "…Kind: Options");
      await t.wait(600);
      await t.scrollTo(last('input[placeholder="Add option ⏎"]'));
      await t.type(last('input[placeholder="Add option ⏎"]'), "Single acting", "Type each option, then Enter");
      await t.press("Enter");
      await t.type(last('input[placeholder="Add option ⏎"]'), "Double acting");
      await t.press("Enter");
      await t.zoom(last("div.rounded-xl"), { scale: 1.4 });
      await t.caption("The options to pick from");
      await t.wait(2400);
    },
  },
  {
    id: "settings-categories/4",
    viewport: "pc",
    shot: "PC. On the Stroke (mm) field, type “ {}mm” in the In the name as box; move the Type field up with its arrow; then open Inventory → Pneumatics to show an item named with it.",
    start: "/settings",
    warm: ["/inventory", "/inventory/c/pneumatics"],
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await pneumatics(page, "fields");
    },
    run: async (t) => {
      const field = (label: string) => `${EDITOR} div.rounded-xl:has(input[aria-label="Field name"][value="${label}"])`;
      await t.scrollTo(field("Stroke (mm)"));
      await t.zoom(field("Stroke (mm)"), { scale: 1.4 });
      await t.type(`${field("Stroke (mm)")} input[aria-label="In the name as"]`, " {}mm", "In the name as: {} is the value", { replace: true });
      await t.caption("So a stroke of 50 reads 50mm");
      await t.wait(1600);
      await t.unzoom();
      await t.click(`${field("Type")} button[aria-label="Move up"]`, "↑ moves Type first: the name's order");
      await t.wait(1600);
      await t.click('aside a[href="/inventory"]', "Now Inventory…");
      await t.click('main button:has-text("COTS & Motion")', "…COTS & Motion…");
      await t.click('main a[href="/inventory/c/pneumatics"]', "…Pneumatics");
      const item = `main [data-item="${CYLINDER}"]`;
      await t.waitFor(item);
      await t.caption("The name is built from its fields");
      await t.zoom(item, { scale: 1.5 });
      await t.wait(2600);
    },
  },
  {
    id: "settings-categories/5",
    viewport: "pc",
    shot: "PC. Hover the ✕ of a used field to show “Items use this field; hide it instead”, click Hide instead; click ↓ Later once; point at Delete category without clicking.",
    start: "/settings",
    // Between Sprockets and Wheels & rollers in COTS & Motion, so ↓ Later visibly moves it.
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await pneumatics(page, "ordered");
      await localSql("UPDATE inventory_categories SET position = 4 WHERE id = 'pneumatics'");
      await page.reload({ waitUntil: "load" });
      await page.locator('main button:text-is("Pneumatics")').click();
      await page.waitForTimeout(400);
    },
    run: async (t) => {
      const stroke = `${EDITOR} div.rounded-xl:has(input[aria-label="Field name"][value="Stroke (mm)"])`;
      await t.scrollTo(stroke);
      await t.zoom(stroke, { scale: 1.4 });
      await t.hover(`${stroke} button[aria-label="Delete field"]`, "✕ is grey: items use this field; hide it instead");
      await t.wait(2200);
      await t.click(`${stroke} button[aria-label="Hide"]`, "Hide: off the item windows, values kept");
      await t.wait(1600);
      await t.unzoom();
      await t.scrollTo('main button:text-is("↓ Later")');
      await t.click('main button:text-is("↓ Later")', "↓ Later moves the category down its list");
      await t.wait(600);
      await t.scrollTo('main button:text-is("Wheels & rollers")');
      await t.zoom('main div.rounded-xl:has(button[aria-expanded]:has-text("COTS & Motion"))', { scale: 1.4 });
      await t.caption("Now after Wheels & rollers");
      await t.wait(2000);
      await t.unzoom();
      await t.scrollTo('main button:text-is("Delete category")');
      await t.hover('main button:text-is("Delete category")', "Delete category: only once its items moved");
      await t.wait(2400);
    },
  },
]);
