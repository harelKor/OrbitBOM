// Shared by the Inventory recording scripts (record/browse-inventory.ts … move-delete-items.ts).
import type { Page } from "playwright-core";
import { DEMO_IDS } from "./api";

// Inventory remembers its folds, Filters and Cards | List | Table in this browser (the recorder
// keeps one browser per viewport): a clip starts from the page's defaults.
export async function freshInventory(page: Page) {
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("orbit-inventory-")) localStorage.removeItem(k);
  });
  await page.reload({ waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
}

// The right-hand robots panel (open on a PC at first): closed for a wider page.
export async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}

// A demo item's card (or List / Table row) on the page.
export const card = (key: string) => `main [data-item="${DEMO_IDS.item(key)}"]`;
// The item window.
export const WIN = "dialog[open]";

// The add box asks the stores through /api/inventory/search (the server calls the vendors' sites):
// answered here instead, so a recording never reaches a real store. `groups`: what to list for a
// search containing each key (made-up prices; the pictures are the app's category drawings).
type Offer = { vendor: string; url: string; title: string; image: string | null; price: number | null };
export type StoreGroup = { title: string; image: string | null; offers: Offer[] };
export async function fakeStores(page: Page, groups: Record<string, StoreGroup[]> = {}) {
  await page.route("**/api/inventory/search**", async (route) => {
    const q = new URL(route.request().url()).searchParams.get("q")?.toLowerCase() ?? "";
    const hit = Object.entries(groups).find(([k]) => q.includes(k))?.[1] ?? [];
    await new Promise((r) => setTimeout(r, 700));
    await route.fulfill({
      json: {
        groups: hit,
        elsewhere: [
          { name: "AndyMark", url: "https://www.andymark.com/search?q=" + encodeURIComponent(q) },
          { name: "REV", url: "https://www.revrobotics.com/search?q=" + encodeURIComponent(q) },
        ],
        english: null,
        web: null,
      },
    });
  });
  // Product links and store pictures never leave this computer either.
  await page.route(/^https:\/\/(?!localhost)/, (route) => route.abort());
}

// "Read this product link": the server action readProductLink fetches the store's page. For a
// recording its answer is given here instead (Next's server action reply, a made-up product), so
// nothing reads a real store. Only the POST carrying `url` is answered; other actions go through.
export type FakeProduct = { title: string; url: string; site: string; price: number; image: string | null };
export async function fakeProductLink(page: Page, product: FakeProduct) {
  await page.route(
    (u) => u.origin === "http://localhost:3000",
    async (route) => {
      const req = route.request();
      if (req.method() !== "POST" || !req.headers()["next-action"] || !(req.postData() ?? "").includes(product.url)) return route.fallback();
      await new Promise((r) => setTimeout(r, 1500));
      await route.fulfill({
        status: 200,
        contentType: "text/x-component",
        body: `0:{"a":"$@1","q":"","i":true,"b":"development"}\n1:${JSON.stringify({ product })}\n`,
      });
    },
  );
}
