import { clips } from "../api";

// Only step 2 is recorded here. Steps 1, 3, 4 and 5 need Chrome's own install prompt, a phone's
// home screen, a production build with its service worker, or airplane mode.
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export default clips([
  {
    id: "install-and-offline/2",
    viewport: "phone",
    shot: "Phone (iPhone size). Open ☰, tap Install app; the Install OrbitParts window shows the three iPhone steps; tap Got it.",
    start: "/",
    // An iPhone gives no install prompt; the button tells it from the browser's user agent.
    prepare: async ({ page }) => {
      // A string, not a function: tsx would wrap the getter in a helper the page doesn't have.
      await page.evaluate(`
        try { localStorage.removeItem("orbit:install-app-done"); } catch (e) {}
        Object.defineProperty(Navigator.prototype, "userAgent", { configurable: true, get() { return ${JSON.stringify(IPHONE_UA)}; } });
      `);
    },
    run: async (t) => {
      await t.click('[aria-label="Pages"]', "Open ☰");
      await t.click('aside button:has-text("Install app")', "Tap Install app");
      await t.waitFor('dialog[open]:has-text("Install OrbitParts")');
      await t.caption("On an iPhone: three steps in Safari");
      await t.zoom("dialog[open] ol", { scale: 1.25 });
      await t.wait(3500);
      await t.unzoom();
      await t.click('dialog[open] button:text-is("Got it")', "Got it");
      await t.wait(1200);
    },
  },
]);
