import { clips, DEMO_IDS } from "../api";
import { DEV, devEmail, localSql } from "../team";

const ONSHAPE = 'main section:has(h2:text-is("Onshape"))';

export default clips([
  {
    id: "your-profile/1",
    viewport: "phone",
    shot: "Phone. Open ☰, tap Profile at the bottom; the profile page opens with the name and email.",
    start: "/",
    warm: ["/profile"],
    run: async (t) => {
      await t.click('[aria-label="Pages"]', "Open ☰");
      await t.wait(500);
      await t.click('aside a[href="/profile"]', "Profile, at the bottom");
      await t.waitFor("main h1");
      await t.caption("Your name and email");
      await t.zoom("main h1", { scale: 1.5 });
      await t.wait(2600);
    },
  },
  {
    id: "your-profile/2",
    viewport: "phone",
    shot: "Phone. On Profile tap Rename, clear the box, type “Noa K.”, tap Save; the heading shows the new name.",
    start: "/profile",
    captionAt: "top",
    run: async (t) => {
      await t.click('main button:text-is("Rename")', "Rename");
      await t.type('main input[aria-label="Your name"]', "Noa K.", "Type the name the team sees", { replace: true });
      await t.click('main button[type="submit"]:text-is("Save")', "Save");
      await t.waitFor('main h1:text-is("Noa K.")');
      await t.caption("Your new name, everywhere");
      await t.zoom('main h1:text-is("Noa K.")', { scale: 1.5 });
      await t.wait(2400);
    },
  },
  {
    id: "your-profile/3",
    viewport: "phone",
    as: "cad",
    shot: "Phone. Profile of a CAD Team member: zoom on the Team box showing CAD Team and “Demo Bot · Intake”, and the line “An admin sets your team on the Members page.”",
    start: "/profile",
    // The dev account plays a CAD Team member designing the Intake (put back after the clip).
    prepare: async ({ page }) => {
      await localSql(`UPDATE members SET system_id = $2 WHERE ${DEV}`, [devEmail(), DEMO_IDS.system("intake")]);
      await page.reload({ waitUntil: "load" });
    },
    run: async (t) => {
      try {
        const team = 'main section:has-text("An admin sets your team")';
        await t.waitFor(`${team}:has-text("Intake")`);
        await t.caption("Your team: CAD Team, on the Intake");
        await t.zoom(`${team} span:text-is("CAD Team")`, { scale: 1.3 });
        await t.wait(2600);
        await t.caption("An admin sets it on the Members page");
        await t.wait(2600);
      } finally {
        await localSql(`UPDATE members SET system_id = NULL WHERE ${DEV}`, [devEmail()]);
      }
    },
  },
  {
    id: "your-profile/4",
    viewport: "pc",
    shot: "PC. Profile: scroll to Onshape, point at the team's calls line, click Connect Onshape (cut before Onshape's page); then a second take back on Profile showing the green “Onshape is connected.” note and Disconnect.",
    start: "/profile",
    // Onshape's page isn't part of the video: the click goes nowhere here (no Onshape app locally),
    // and the second take is Profile as it comes back from Onshape, with the account connected.
    prepare: async ({ page }) => {
      await page.route("**/api/onshape/connect**", (route) => route.fulfill({ status: 204 }));
    },
    run: async (t) => {
      try {
        await t.scrollTo(ONSHAPE);
        await t.hover(`${ONSHAPE} p:has-text("Team:")`, "The team's Onshape calls");
        await t.wait(1600);
        await t.click(`${ONSHAPE} a:text-is("Connect Onshape")`, "Connect Onshape");
        await t.wait(600);
        await t.caption("Allow OrbitParts on Onshape's page…");
        await t.offCamera(() => localSql(`UPDATE members SET onshape_connected = true WHERE ${DEV}`, [devEmail()]));
        await t.wait(1400);
        await t.goto("/profile?onshape=connected");
        await t.caption("…and you're back: connected");
        await t.zoom('main [role="status"]:has-text("Onshape is connected.")', { scale: 1.5 });
        await t.wait(2200);
        await t.unzoom();
        await t.hover(`${ONSHAPE} button:text-is("Disconnect")`, "Disconnect removes the link");
        await t.wait(2000);
      } finally {
        await localSql(`UPDATE members SET onshape_connected = false WHERE ${DEV}`, [devEmail()]);
      }
    },
  },
  {
    id: "your-profile/5",
    viewport: "pc",
    shot: "PC. Profile's Onshape box: zoom on “Team: N of … Onshape calls today · N of … this year”.",
    start: "/profile",
    run: async (t) => {
      await t.scrollTo(ONSHAPE);
      await t.caption("The whole team's Onshape calls");
      await t.zoom(`${ONSHAPE} p:has-text("Team:")`, { scale: 1.6 });
      await t.hover(`${ONSHAPE} p:has-text("Team:") span >> nth=0`, "Today, out of the day's share");
      await t.wait(2000);
      await t.hover(`${ONSHAPE} p:has-text("Team:") span >> nth=1`, "This year, out of the yearly allowance");
      await t.wait(2600);
    },
  },
]);
