import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";

const R = DEMO_IDS.robot;
const FACTORY = `/robots/${R}/factory`;
const BETH_EL = `${FACTORY}/beth-el`;
const ZIVUDIM = `${FACTORY}/zivudim`;
const PCBWAY = `${FACTORY}/3d-pcbway`;
const select = (name: string) => `main [aria-label="Select ${name}"]`;
const packOf = (name: string) => `[data-batch-card]:has-text("${name}")`;
const pack = (name: string) => `main ${packOf(name)}`;
const section = (title: string) => `main section:has(h2:text-is("${title}"))`;
const BIG = (text: string) => `div[role="dialog"] button:text-is("${text}")`;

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
    id: "factory-fab/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Left panel → Factory Fab; the page shows Zivudim, ARAN, PCBway, Beth El boxes; tap Beth El.",
    start: `/robots/${R}`,
    warm: [FACTORY, BETH_EL],
    run: async (t) => {
      await t.click('[aria-label="Pages"]', "Open the left panel");
      await t.click(`aside a[href="${FACTORY}"]`, "Factory Fab");
      await t.waitFor(`main a[href="${BETH_EL}"]`);
      await t.caption("One box per factory: parts waiting there");
      await t.wait(2000);
      await t.scrollTo(`main a[href="${BETH_EL}"]`);
      await t.click(`main a[href="${BETH_EL}"]`, "Tap Beth El");
      await t.waitFor('main button:text-is("＋ Pack")');
      await t.wait(2000);
    },
  },
  {
    id: "factory-fab/2",
    viewport: "pc",
    shot: "PC. Beth El page: press ＋ Pack, tap two Released cards, press ✓ Create pack; then open the Zivudim page to show packs named by material.",
    start: BETH_EL,
    warm: [ZIVUDIM],
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click('main button:text-is("＋ Pack")', "Press ＋ Pack");
      await t.click(select("Hood Plate"), "Tap the parts going out together");
      await t.click(select("Hood Side Plate"));
      await t.wait(600);
      await t.click('main button:text-is("✓ Create pack")', "✓ Create pack");
      await t.waitFor(`${section("Packs")} ${packOf("Hood Side Plate")}`);
      await t.zoom(pack("Hood Side Plate"), { scale: 1.4 });
      await t.caption("The pack, under Packs");
      await t.wait(2000);
      await t.unzoom();
      await t.click(`aside a[href="${ZIVUDIM}"]`, "Zivudim packs by itself");
      await t.waitFor(pack("Climber Base Plate"));
      await t.caption("One pack per material");
      await t.zoom(section("Packs"), { scale: 1.2 });
      await t.wait(2600);
    },
  },
  {
    id: "factory-fab/3",
    viewport: "pc",
    shot: "PC. On the pack card click the download icon; the zip downloads; open it to show the file names with quantities.",
    start: ZIVUDIM,
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      // The zip's files come from Onshape, which local dev hasn't: answer it with an empty file so
      // the click ends as it does live (the browser saves it; nothing shows on the page).
      await page.route(/\/api\/groups\/[^/]+\/zip$/, (route) => route.fulfill({ body: Buffer.alloc(0), contentType: "application/zip", headers: { "content-disposition": 'attachment; filename="pack.zip"' } }));
    },
    run: async (t) => {
      const icon = `${pack("Climber Base Plate")} button[aria-label^="Download"]`;
      await t.zoom(pack("Climber Base Plate"), { scale: 1.4 });
      await t.hover(icon, "The pack's download icon");
      await t.wait(1200);
      await t.click(icon, "One zip, each file named with how many to make");
      await t.wait(2600);
    },
  },
  {
    id: "factory-fab/4",
    viewport: "phone",
    shot: "Phone. Tap the pack's big status button, pick In Factory; later pick Ready for QA, then In Stock; the pack moves to In Stock.",
    start: PCBWAY,
    captionAt: "top",
    prepare: async ({ page }) => scrollAt(page, pack("Cable Guide"), 240),
    run: async (t) => {
      const button = `${pack("Cable Guide")} button[aria-haspopup="dialog"]`;
      await t.click(button, "Tap the pack's big status button");
      await t.click(BIG("In Factory"), "In Factory: the factory has it");
      await t.waitFor(`${button}:has-text("In Factory")`);
      await t.wait(1400);
      await t.click(button, "Back in the shop?");
      await t.click(BIG("Ready for QA"), "Ready for QA");
      await t.waitFor(`${button}:has-text("Ready for QA")`);
      await t.wait(1400);
      await t.click(button, "Checked and on the shelf");
      await t.click(BIG("In Stock"), "In Stock");
      await t.wait(1500);
      // In Stock starts folded.
      await t.click(`${section("In Stock")} button[aria-expanded]`, "It moved to In Stock");
      await t.waitFor(`${section("In Stock")} ${packOf("Cable Guide")}`);
      await t.scrollTo(`${section("In Stock")} ${packOf("Cable Guide")}`);
      await t.wait(2200);
    },
  },
]);
