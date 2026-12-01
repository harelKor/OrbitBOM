import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { fakeProductLink, fakeStores, freshInventory, robotsPanel } from "../inventory";

const BOX = 'main input[aria-label="Add or find an item"]';
const SHEET = 'dialog[open]:has(h2:text-is("Add an item"))';
const FALCON = '/categories/motors.png';
const STORES = {
  falcon: [
    {
      title: "Falcon 500 Brushless Motor Powered by Talon FX",
      image: FALCON,
      offers: [
        { vendor: "WCP", url: "https://wcproducts.com/products/falcon500", title: "Falcon 500 Brushless Motor Powered by Talon FX", image: FALCON, price: 199.99 },
        { vendor: "VEX Robotics", url: "https://www.vexrobotics.com/217-6515.html", title: "Falcon 500 Brushless Motor", image: FALCON, price: 209.99 },
      ],
    },
    { title: "Falcon 500 Spline Shaft Adapter (1/2 in. Hex)", image: "/categories/hubs-adapters.png", offers: [{ vendor: "WCP", url: "https://wcproducts.com/products/falcon-hex-adapter", title: "Falcon 500 Spline Shaft Adapter (1/2 in. Hex)", image: "/categories/hubs-adapters.png", price: 12.99 }] },
    { title: "Falcon 500 Pinion Gear 14T", image: "/categories/pinions-adapters.png", offers: [{ vendor: "VEX Robotics", url: "https://www.vexrobotics.com/217-8079.html", title: "Falcon 500 Pinion Gear 14T", image: "/categories/pinions-adapters.png", price: 9.99 }] },
  ],
};

// The add form on a phone, opened with "+ Add without searching" (before the clip starts).
const openSheet = async (page: Page) => {
  await page.locator('main button:has-text("+ Add without searching")').click();
  await page.locator(SHEET).waitFor();
  await page.waitForTimeout(500);
};

export default clips([
  {
    id: "add-item/1",
    reseed: true,
    viewport: "phone",
    shot: 'Phone. Inventory: tap the box, type "36t htd 1/2 hex pulley"; the list shows Already on the shelf (the 36T pulley already there), the Add “…” line and Customize specs…; tap Customize specs….',
    start: "/inventory",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await fakeStores(page);
    },
    run: async (t) => {
      await t.type(BOX, "36t htd 1/2 hex pulley", "Type it the way you'd say it");
      await t.waitFor('button:has-text("Customize specs…")');
      await t.zoom('button:has-text("Customize specs…")', { scale: 1.3 });
      await t.caption("Understood: Add “36T HTD… Pulley”");
      await t.wait(1800);
      await t.unzoom();
      await t.hover('div:text-is("Already on the shelf")', "Already on the shelf: is it there?");
      await t.wait(1600);
      await t.click('button:has-text("Customize specs…")', "Customize specs… to check it first");
      await t.waitFor(SHEET);
      await t.wait(2200);
    },
  },
  {
    id: "add-item/2",
    viewport: "pc",
    shot: 'PC. Type "falcon 500" in the box, wait for Products, click a store button on one product; the form opens filled with name, link, price and photo.',
    start: "/inventory",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await freshInventory(page);
      await fakeStores(page, STORES);
      await page.locator(BOX).scrollIntoViewIfNeeded();
    },
    run: async (t) => {
      await t.type(BOX, "falcon 500", "Type: falcon 500");
      const product = 'main div[role="button"]:has-text("Powered by Talon FX")';
      await t.waitFor(product, { timeout: 15_000 });
      await t.caption("Products from the team's stores");
      await t.wait(1600);
      await t.click(`${product} button:has-text("WCP")`, "Click a store");
      await t.waitFor("main form #item-name");
      await t.scrollTo("main form #item-name");
      await t.zoom("main form", { scale: 1.5 });
      await t.caption("Name, store link, price and photo filled in");
      await t.wait(2600);
    },
  },
  {
    id: "add-item/3",
    viewport: "pc",
    shot: "PC. Paste a store product URL into the box, click Read this product link (“Reading the page…”), the form opens with the name, price and picture filled in.",
    start: "/inventory",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await freshInventory(page);
      await fakeStores(page);
      await fakeProductLink(page, {
        title: "NEO 2.0 Brushless Motor",
        url: "https://www.revrobotics.com/rev-21-1652-2/",
        site: "REV Robotics",
        price: 49.99,
        image: "/categories/motors.png",
      });
      await page.locator(BOX).scrollIntoViewIfNeeded();
    },
    run: async (t) => {
      await t.click(BOX, "Paste the product page's address");
      await t.page.locator(BOX).fill("https://www.revrobotics.com/rev-21-1652-2/");
      await t.wait(900);
      const read = 'main button:has-text("Read this product link")';
      await t.click(read, "Read this product link");
      await t.waitFor('main :text("Reading the page…")').catch(() => {});
      await t.waitFor("main form #item-name");
      await t.scrollTo("main form #item-name");
      await t.zoom("main form", { scale: 1.5 });
      await t.caption("Name, price and picture from the page");
      await t.wait(2600);
    },
  },
  {
    id: "add-item/4",
    viewport: "phone",
    shot: "Phone. In the Add an item sheet: tap Gears, pick 36 in Teeth and 1/2 hex in Bore; the name fills in; tap + three times; tap Place and pick a drawer on the map.",
    start: "/inventory",
    captionAt: "top",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await openSheet(page);
    },
    run: async (t) => {
      await t.click(`${SHEET} button[role="tab"]:has-text("COTS")`, "Category: the group…");
      await t.click(`${SHEET} button[aria-pressed]:text-is("Gears")`, "…then Gears");
      await t.type(`${SHEET} input[aria-label="Teeth"]`, "36", "Teeth: 36");
      await t.click(`${SHEET} button[role="combobox"][aria-label="Bore"]`, "Bore");
      await t.click(`${SHEET} [role="option"] button:text-is('1/2" Hex')`, '1/2" Hex');
      await t.scrollTo(`${SHEET} #item-name`);
      await t.zoom(`${SHEET} #item-name`, { scale: 1.3 });
      await t.caption("The name fills itself in");
      await t.wait(1400);
      await t.unzoom();
      const plus = `${SHEET} input[aria-label="In stock"] + button`;
      await t.click(plus, "+ three times: 3 on the shelf");
      await t.click(plus);
      await t.click(plus);
      await t.wait(600);
      await t.click(`${SHEET} button[aria-label="Place on the shop map"]`, "Place: on the shop map");
      const pick = 'dialog[open]:has(h2:text-is("Choose a place"))';
      await t.waitFor(`${pick} [aria-label="Shop map"]`);
      await t.caption("It opens on where gears usually go");
      await t.wait(3000);
      await t.click(`${pick} [data-spot="${DEMO_IDS.place("drawer-gears")}"]`, "Tap the drawer: chosen");
      await t.wait(1200);
      await t.scrollTo(`${SHEET} button[aria-label="Place on the shop map"]`);
      await t.wait(1600);
    },
  },
  {
    id: "add-item/5",
    viewport: "phone",
    shot: "Phone. In the sheet, point at Take photo (the phone's camera) and Upload. Type a price in $ each.",
    start: "/inventory",
    captionAt: "top",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await openSheet(page);
    },
    run: async (t) => {
      const take = `${SHEET} button:has-text("Take photo")`;
      await t.scrollTo(take);
      await t.zoom(take, { scale: 1.4 });
      await t.hover(take, "Take photo: the phone's camera");
      await t.wait(1400);
      await t.hover(`${SHEET} button:has-text("Upload")`, "Upload: a picture you have");
      await t.wait(1400);
      await t.unzoom();
      const price = `${SHEET} input[aria-label="Price in dollars"]`;
      await t.scrollTo(price);
      await t.type(price, "12.50", "$ each: the price");
      await t.wait(2000);
    },
  },
  {
    id: "add-item/6",
    viewport: "phone",
    shot: "Phone. Tap Add to inventory; the new card glows at the top; the Added card shows at the bottom; tap + Add a different item; a fresh form opens.",
    start: "/inventory/c/pulleys",
    captionAt: "top",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await openSheet(page);
      // The form filled in before the clip: a 24T pulley, 4 of them.
      await page.locator(`${SHEET} input[aria-label="Teeth"]`).fill("24");
      await page.locator(`${SHEET} button:text-is("HTD 5mm")`).click();
      await page.locator(`${SHEET} input[aria-label="Width (mm)"]`).fill("9");
      await page.locator(`${SHEET} input[aria-label="In stock"]`).fill("4");
      await page.waitForTimeout(400);
    },
    run: async (t) => {
      await t.click(`${SHEET} button:text-is("Add to inventory")`, "Add to inventory");
      await t.waitFor('[role="dialog"][aria-label="Item added"]');
      await t.caption("It glows at the top; Added at the bottom");
      await t.wait(2200);
      await t.click('[role="dialog"][aria-label="Item added"] button:has-text("+ Add a different item")', "+ Add a different item");
      await t.waitFor(SHEET);
      await t.caption("A fresh form, same category and place");
      await t.wait(2200);
    },
  },
]);
