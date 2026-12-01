import { Pool } from "pg";
import { clips, DEMO_IDS } from "../api";
import { demoId, localDatabaseUrl } from "../local";

// The Intake has changes waiting in Onshape (seed.ts seedCad), so its Commit window opens.
const INTAKE = `/robots/${DEMO_IDS.robot}/systems/${DEMO_IDS.system("intake")}`;
const CHIP = 'main button:has-text("waiting in Onshape")';
// The signed-in dev account shows "Connected" on Profile for step 1 (it never really connects to
// Onshape locally); put back after the clip.
const connected = async (on: boolean) => {
  const pool = new Pool({ connectionString: localDatabaseUrl(), max: 1 });
  await pool.query("UPDATE members SET onshape_connected = $1 WHERE lower(email) = lower($2)", [on, process.env.DEV_LOGIN_EMAIL]);
  await pool.end();
};

export default clips([
  {
    id: "onshape-calls/1",
    viewport: "pc",
    shot: "PC. Profile page: scroll to the Onshape box and point at the Team … calls today · … this year line, then at the Connected line with your own count.",
    start: "/profile",
    prepare: async ({ page }) => {
      await connected(true);
      await page.reload();
    },
    run: async (t) => {
      try {
        const box = 'main section:has(h2:text-is("Onshape"))';
        await t.scrollTo(box);
        await t.zoom(box, { scale: 1.5 });
        await t.hover(`${box} p:has-text("Team:")`, "The team's calls today, and this year");
        await t.wait(2500);
        await t.hover(`${box} p:has-text("Connected.")`, "And your own account's today");
        await t.wait(2500);
      } finally {
        await connected(false);
      }
    },
  },
  {
    id: "onshape-calls/2",
    viewport: "pc",
    shot: "PC. Demo system page: hover Update System until the cost popup shows; move to a part card's download menu and hover STEP until its popup shows (free when already exported).",
    start: INTAKE,
    run: async (t) => {
      await t.hover('main button:text-is("Update System")', "Hover a button: what it costs in Onshape calls");
      await t.zoom('main button:text-is("Update System")', { scale: 1.5 });
      await t.wait(2600);
      await t.unzoom();
      const card = `#part-${demoId("part:intake:1690-26-201-01")}`;
      await t.scrollTo(card);
      await t.click(`${card} button:has-text("Download"):visible`, "A part's download menu");
      const step = 'a[href*="format=STEP"]:visible';
      await t.hover(step, "STEP: free once it's been exported");
      await t.zoom(step, { scale: 1.5 });
      await t.wait(2600);
    },
  },
  {
    id: "onshape-calls/3",
    viewport: "pc",
    shot: "PC. Demo system page with changes waiting: click the N changes waiting in Onshape chip; in the Commit window hover Commit changes (cost popup), untick Update the 3D views and pictures too, hover Commit changes again so the lower cost shows; close the window.",
    start: INTAKE,
    run: async (t) => {
      await t.click(CHIP, "Open the Commit window");
      await t.waitFor('dialog[open] :text("Changes in Onshape")');
      const commit = 'dialog[open] button:text-is("Commit changes")';
      await t.hover(commit, "Commit changes: its cost");
      await t.zoom(commit, { scale: 1.4 });
      await t.wait(2400);
      await t.unzoom();
      await t.click('dialog[open] label:has-text("Update the 3D views and pictures too") input', "Untick Update the 3D views and pictures too");
      await t.wait(600);
      await t.hover(commit, "Fewer calls now");
      await t.zoom(commit, { scale: 1.4 });
      await t.wait(2400);
      await t.unzoom();
      await t.press("Escape", "Close without committing");
      await t.wait(1000);
    },
  },
]);
