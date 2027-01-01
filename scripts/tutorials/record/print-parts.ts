import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const PRINTING = `/robots/${R}/printing`;
const BAMBU = `${PRINTING}/3d-bambu`;
const card = (sys: string, pn: string) => `#part-${demoId(`part:${sys}:${pn}`)}`;
const select = (name: string) => `main [aria-label="Select ${name}"]`;
const packOf = (name: string) => `[data-batch-card]:has-text("${name}")`;
const pack = (name: string) => `main ${packOf(name)}`;
const section = (title: string) => `main section:has(h2:text-is("${title}"))`;
const PANEL = "[data-batch-panel]";
const BIG = (text: string) => `div[role="dialog"] button:text-is("${text}")`;
const HUB = card("drivetrain", "1690-26-112-01");

async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}
const scrollAt = (page: Page, target: string, top: number) => page.locator(target).first().evaluate((el, y) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - y), top);

export default clips([
  {
    id: "print-parts/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Left panel → 3D Printing; the page shows Bambu and Markforged boxes; tap Bambu.",
    start: `/robots/${R}`,
    warm: [PRINTING, BAMBU],
    run: async (t) => {
      await t.click('[aria-label="Pages"]', "Open the left panel");
      await t.click(`aside a[href="${PRINTING}"]`, "3D Printing");
      await t.waitFor(`main a[href="${BAMBU}"]`);
      await t.caption("One box per printer: parts waiting there");
      await t.wait(2400);
      await t.click(`main a[href="${BAMBU}"]`, "Tap Bambu");
      await t.waitFor(`main button:text-is("＋ Pack")`);
      await t.wait(2000);
    },
  },
  {
    id: "print-parts/2",
    viewport: "pc",
    shot: "PC. Bambu page: press ＋ Pack, tap three Released cards, pick P2S, press ✓ Create pack; the pack appears under Packs.",
    start: BAMBU,
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click('main button:text-is("＋ Pack")', "Press ＋ Pack");
      await t.click(select("Note Guide"), "Tap what you'll print together");
      await t.click(select("Sensor Mount"));
      await t.click(select("Cable Clip"));
      await t.wait(600);
      await t.select(`main select[aria-label="The pack's printer"]`, "p2s", "Pick the printer");
      await t.click('main button:text-is("✓ Create pack")', "✓ Create pack");
      await t.waitFor(`${section("Packs")} ${packOf("Note Guide")}`);
      await t.scrollTo(pack("Note Guide"));
      await t.zoom(pack("Note Guide"), { scale: 1.4 });
      await t.caption("The pack, under Packs");
      await t.wait(2400);
    },
  },
  {
    id: "print-parts/3",
    viewport: "pc",
    shot: "PC. On the new pack card click the download icon; three STL files download one after another.",
    start: BAMBU,
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      // The STLs come from Onshape, which local dev hasn't: answer each with an empty file so the
      // click ends as it does live (the browser saves them; nothing shows on the page).
      await page.route(/\/api\/parts\/[^/]+\/export\?/, (route) => route.fulfill({ body: Buffer.alloc(0), contentType: "model/stl", headers: { "content-disposition": 'attachment; filename="part.stl"' } }));
      await scrollAt(page, pack("Note Guide"), 300);
    },
    run: async (t) => {
      const icon = `${pack("Note Guide")} button[aria-label^="Download"]`;
      await t.zoom(pack("Note Guide"), { scale: 1.4 });
      await t.hover(icon, "The pack's download icon");
      await t.wait(1200);
      await t.click(icon, "Each part's own STL, nothing to unzip");
      await t.wait(2600);
    },
  },
  {
    id: "print-parts/4",
    viewport: "phone",
    shot: "Phone. Tap the pack's big status button, pick Sliced; tap again, pick Printing; then Ready for QA.",
    start: BAMBU,
    captionAt: "top",
    prepare: async ({ page }) => scrollAt(page, pack("Camera Hood"), 260),
    run: async (t) => {
      const button = `${pack("Camera Hood")} button[aria-haspopup="dialog"]`;
      await t.click(button, "Tap the pack's big status button");
      await t.click(BIG("Sliced"), "Sliced");
      await t.waitFor(`${button}:has-text("Sliced")`);
      await t.wait(1200);
      await t.click(button, "Tap again");
      await t.click(BIG("Printing"), "Printing");
      await t.waitFor(`${button}:has-text("Printing")`);
      await t.wait(1200);
      await t.click(button, "Off the plate?");
      await t.click(BIG("Ready for QA"), "Ready for QA");
      await t.waitFor(`${pack("Camera Hood")} button[aria-haspopup="dialog"]:has-text("Ready for QA")`);
      await t.scrollTo(pack("Camera Hood"));
      await t.wait(2200);
    },
  },
  {
    id: "print-parts/5",
    viewport: "pc",
    shot: "PC. Open a pack, tap one part's status button, pick Reproduction; press Remove from pack under it; the part shows under Released.",
    start: BAMBU,
    captionAt: "top",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, pack("Wheel Hub"), 260);
    },
    run: async (t) => {
      await t.click(`${pack("Wheel Hub")} [aria-label^="Open the"]`, "Open the pack");
      const hub = `${PANEL} ${HUB}`;
      await t.waitFor(hub);
      await t.scrollTo(hub);
      await t.click(`${hub} button[aria-haspopup="dialog"]:has-text("Printing")`, "A print failed: tap its status");
      await t.click(BIG("Reproduction"), "Reproduction");
      await t.waitFor(`${hub} button[aria-haspopup="dialog"]:has-text("Reproduction")`);
      await t.wait(1200);
      await t.click(`${PANEL} div.flex-col:has(${HUB}) > button:text-is("Remove from pack")`, "Remove from pack");
      await t.waitFor(`${section("Released")} ${HUB}`);
      await t.scrollTo(`${section("Released")} ${HUB}`);
      await t.zoom(`${section("Released")} ${HUB}`, { scale: 1.4 });
      await t.caption("Under Released: ready for the next pack");
      await t.wait(2400);
    },
  },
]);
