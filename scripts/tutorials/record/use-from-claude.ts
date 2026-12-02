import { clips } from "../api";
import { robotsPanel } from "../inventory";
import { allowClipboard, DEV, devEmail, localSql } from "../team";

const CLAUDE = 'main section:has(h2:text-is("Use OrbitParts from Claude"))';
// The newest AI log: the dev account's Claude setting the Intake plates' material (seed.ts seedAiLogs).
const NEWEST = "main ul.space-y-2 > li:nth-child(1)";

// use-from-claude/2, /3 and /4 happen in claude.ai (Settings → Connectors, a chat with the
// connector on): not recorded here.
export default clips([
  {
    id: "use-from-claude/1",
    viewport: "pc",
    shot: "PC. Profile: scroll to Use OrbitParts from Claude, type “My laptop” in the label box, click Create connector link; the green box shows the link; click Copy (it reads Copied). Blur the link itself in the video.",
    start: "/profile",
    prepare: async ({ page }) => {
      await allowClipboard(page);
      // The link is a working key to the local site: blurred, as the shot asks.
      await page.addStyleTag({ content: "main input[readonly] { filter: blur(6px); }" });
    },
    run: async (t) => {
      try {
        await t.scrollTo(CLAUDE);
        await t.type(`${CLAUDE} input[placeholder="Label, e.g. My laptop"]`, "My laptop", "A label you'll recognise");
        await t.click(`${CLAUDE} button:text-is("Create connector link")`, "Create connector link");
        await t.waitFor(`${CLAUDE} [role="status"] input[readonly]`);
        await t.caption("Your link, shown only once");
        await t.zoom(`${CLAUDE} [role="status"]`, { scale: 1.4 });
        await t.wait(1600);
        await t.click(`${CLAUDE} [role="status"] button:text-is("Copy")`, "Copy it right away");
        await t.waitFor(`${CLAUDE} [role="status"] button:text-is("Copied")`);
        await t.caption("Copied: keep it to yourself");
        await t.wait(2200);
      } finally {
        await localSql(`DELETE FROM mcp_tokens WHERE label = 'My laptop' AND member_id = (SELECT id FROM members WHERE ${DEV})`, [devEmail()]);
      }
    },
  },
  {
    id: "use-from-claude/5",
    viewport: "pc",
    shot: "PC. AI logs: open the newest row to show each part's field old → new; point at Revert change.",
    start: "/ai-logs",
    reseed: true,
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.caption("Your Claude's change, at the top");
      await t.zoom(`${NEWEST} summary`, { scale: 1.4 });
      await t.wait(1400);
      await t.click(`${NEWEST} summary span:text-is("Update parts")`, "Open it");
      await t.unzoom();
      await t.waitFor(`${NEWEST} details[open] li:has-text("Material")`);
      await t.caption("Each part: the old value → the new one");
      await t.zoom(`${NEWEST} details > div`, { scale: 1.5 });
      await t.wait(3000);
      await t.unzoom();
      await t.hover(`${NEWEST} button:text-is("Revert change")`, "Revert change takes it all back");
      await t.zoom(`${NEWEST} button:text-is("Revert change")`, { scale: 1.5 });
      await t.wait(2200);
    },
  },
  {
    id: "use-from-claude/6",
    viewport: "pc",
    shot: "PC. Profile: in the list of connector links, click Revoke on an old one, confirm Revoke; the row disappears.",
    start: "/profile",
    run: async (t) => {
      const old = `${CLAUDE} li:has(span:text-is("Old laptop"))`;
      await t.scrollTo(CLAUDE);
      await t.caption("Your links: when made, when last used");
      await t.zoom(`${CLAUDE} ul`, { scale: 1.5 });
      await t.wait(1800);
      await t.click(`${old} button:text-is("Revoke")`, "Revoke the old one");
      await t.unzoom();
      const ask = 'dialog[open]:has(h2:text-is("Revoke this link?"))';
      await t.waitFor(ask);
      await t.click(`${ask} button:text-is("Revoke")`, "Revoke: it stops at once");
      await t.page.locator(old).waitFor({ state: "detached" });
      await t.zoom(`${CLAUDE} ul`, { scale: 1.5 });
      await t.caption("Gone. Make a new link for the next device");
      await t.wait(2400);
    },
  },
]);
