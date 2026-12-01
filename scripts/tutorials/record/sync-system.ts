import { clips, DEMO_IDS } from "../api";

// Only the steps filmed on OrbitParts itself; the others ("onshape:" shots) are recorded by hand
// in Onshape. The Intake has changes waiting in Onshape (seed.ts seedCad).
const INTAKE = `/robots/${DEMO_IDS.robot}/systems/${DEMO_IDS.system("intake")}`;
const CHIP = 'main button:has-text("waiting in Onshape")';

export default clips([
  {
    id: "sync-system/1",
    viewport: "pc",
    shot: "PC. Profile page: scroll to the Onshape section, hover then click **Connect Onshape** (stop before leaving the site).",
    start: "/profile",
    // Connect Onshape goes on to Onshape's sign-in: answered here with nothing, so the page stays.
    prepare: async ({ page }) => {
      await page.route("**/api/onshape/connect", (route) => route.fulfill({ status: 204 }));
    },
    run: async (t) => {
      const box = 'main section:has(h2:text-is("Onshape"))';
      await t.scrollTo(box);
      await t.zoom(box, { scale: 1.4 });
      await t.hover('main a:text-is("Connect Onshape")', "Profile → Onshape: Connect Onshape");
      await t.wait(1500);
      await t.click('main a:text-is("Connect Onshape")', "Onshape asks you to allow OrbitParts: allow it");
      await t.wait(2200);
    },
  },
  {
    id: "sync-system/6",
    viewport: "pc",
    shot: `PC. A system page with changes waiting: point at Update System at the top, then click the amber "N changes waiting in Onshape" chip so the Commit window opens.`,
    start: INTAKE,
    run: async (t) => {
      await t.zoom('main button:text-is("Update System")', { scale: 1.5 });
      await t.hover('main button:text-is("Update System")', "Update System: the same check as the panel's");
      await t.wait(2000);
      await t.click(CHIP, "Changes found but not committed: tap the chip");
      await t.waitFor('dialog[open] :text("Changes in Onshape")');
      await t.unzoom();
      await t.caption("The Commit window opens again");
      await t.wait(2500);
    },
  },
]);
