import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const dash = `/robots/${R}`;
const system = (key: "drivetrain" | "intake") => `/robots/${R}/systems/${DEMO_IDS.system(key)}`;
const card = (sys: string, pn: string) => `#part-${demoId(`part:${sys}:${pn}`)}`;
const statusOf = (sys: string, pn: string, label: string) => `${card(sys, pn)} button[aria-haspopup="dialog"]:has-text("${label}")`;
const BATCH_MENU = 'div[role="dialog"]:has(input[placeholder="Set status for all…"])';
const MENU = 'div[role="dialog"]:has(input[placeholder="Search status…"])';

// modes-and-teams/1 (sign in with Google, Waiting for approval, an invite link) isn't recorded:
// it needs Google sign-in and a brand-new account.
export default clips([
  {
    id: "modes-and-teams/2",
    viewport: "phone",
    as: "none",
    shot: "Phone. Signed in as a member with no team: show the read-only note at the top of the robot dashboard, open ☰ → Profile, zoom on the Team badge reading Unassigned and the line under it.",
    start: dash,
    warm: ["/profile"],
    run: async (t) => {
      await t.caption("No team yet: the app is read-only");
      await t.zoom('main p[role="status"]', { scale: 1.15 });
      await t.wait(2500);
      await t.unzoom();
      await t.click('[aria-label="Pages"]', "Open ☰");
      await t.click('aside a[href="/profile"]', "Profile");
      await t.waitFor('main section:has-text("Unassigned")');
      await t.caption("Your team: Unassigned");
      await t.zoom('main section:has-text("Unassigned")', { scale: 1.15 });
      await t.wait(2200);
      await t.caption("Only an admin can set it, on Members");
      await t.wait(2000);
    },
  },
  {
    id: "modes-and-teams/3",
    viewport: "pc",
    as: "build",
    shot: "PC. As a Build Team member on Shop Fab: open a part's status menu to show the four Build statuses (Released, In Process 1, Post Processing, Ready for QA), close it.",
    start: `${dash}/fab`,
    run: async (t) => {
      // On Shop Fab a part's status is set on its batch (a loose card's pill isn't a menu).
      await t.click('main button[aria-haspopup="dialog"]:has-text("Ready to Fab")', "Open a batch's status menu");
      await t.waitFor(BATCH_MENU);
      await t.caption("The Build Team's statuses");
      await t.zoom(BATCH_MENU, { scale: 1.5 });
      await t.wait(3000);
      await t.unzoom();
      await t.press("Escape", "Close it");
      await t.wait(1000);
    },
  },
  {
    id: "modes-and-teams/4",
    viewport: "pc",
    as: "cad",
    shot: "PC. As a CAD Team member on a system page: open a part's status menu (Release, Reproduction, Secondary Production show), close it; point at Bulk edit at the top.",
    start: system("intake"),
    captionAt: "top",
    // The cards high on the screen, so the whole menu opens under the part.
    prepare: async ({ page }) => page.evaluate(() => window.scrollTo(0, 260)),
    run: async (t) => {
      await t.click(statusOf("intake", "1690-26-201-02", "Not Started"), "Open a part's status menu");
      await t.waitFor(MENU);
      await t.caption("Release, Reproduction, Secondary Production");
      await t.zoom(MENU, { scale: 1.35 });
      await t.wait(3000);
      await t.unzoom();
      await t.press("Escape", "Close it");
      await t.wait(600);
      await t.hover('main button:text-is("Bulk edit")', "Bulk edit: the CAD Team's too");
      await t.wait(1800);
    },
  },
  {
    id: "modes-and-teams/5",
    viewport: "pc",
    shot: "PC. Signed in as an admin on a system page in Edit: click Build in the top bar (the page reloads with fewer buttons), then CAD, then Edit again; Settings appears and disappears in the left panel.",
    start: system("drivetrain"),
    run: async (t) => {
      await t.caption("Admins: Edit, CAD or Build");
      await t.zoom('header button:text-is("CAD")', { scale: 1.6 });
      await t.wait(1500);
      await t.unzoom();
      await t.click('header button:text-is("Build")', "Build: the app as the Build Team sees it");
      await t.wait(1500);
      await t.caption("Fewer buttons, and no Settings on the left");
      await t.zoom('aside a[href="/profile"]', { scale: 1.6 });
      await t.wait(2000);
      await t.click('header button:text-is("CAD")', "CAD: as the CAD Team sees it");
      await t.wait(2200);
      await t.click('header button:text-is("Edit")', "Edit: everything");
      await t.wait(1200);
      await t.caption("Settings is back");
      await t.zoom('aside a[href="/settings"]', { scale: 1.6 });
      await t.wait(2200);
    },
  },
  {
    id: "modes-and-teams/6",
    viewport: "pc",
    as: "mentor",
    shot: "PC. Signed in as a mentor on Home: zoom on the CAD tile's orange badge reading “2 to approve”, click it, the CAD page opens.",
    start: "/",
    warm: [`${dash}/cad-review`],
    run: async (t) => {
      await t.caption("Mentors: comments to approve");
      await t.zoom(`main a[href="${dash}/cad-review"] [aria-label$="waiting on you"]`, { scale: 1.6 });
      await t.wait(2500);
      await t.unzoom();
      await t.click(`main a[href="${dash}/cad-review"]`, "Open CAD");
      await t.waitFor("main");
      await t.wait(2500);
    },
  },
]);
