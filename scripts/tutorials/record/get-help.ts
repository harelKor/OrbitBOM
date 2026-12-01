import { clips, DEMO_IDS } from "../api";

const R = DEMO_IDS.robot;
const BATCHES = "/tutorials/fab/shop-fab-batches";
const SEARCH = 'header input[placeholder^="Search parts"]';

export default clips([
  {
    id: "get-help/1",
    viewport: "phone",
    shot: "Phone. On Shop Fab, tap ? in the top bar; the help window slides up with Make a batch on Shop Fab; tap the card so the full tutorial opens.",
    start: `/robots/${R}/fab`,
    warm: [BATCHES],
    run: async (t) => {
      await t.click('[aria-label="Help for this page"]', "Tap ? for this page's help");
      await t.waitFor('dialog[open] h3:has-text("Make a batch on Shop Fab")');
      await t.caption("The tutorial for Shop Fab");
      await t.wait(2200);
      await t.click('dialog[open] [role="link"] h3', "Tap it for the full tutorial");
      await t.waitFor('main h1:has-text("Make a batch on Shop Fab")');
      await t.wait(2000);
    },
  },
  {
    id: "get-help/2",
    viewport: "pc",
    shot: "PC. Click the top bar search, type “how do i make a batch for the laser” slowly; the dropdown shows Pages & features (Shop Fab) and Tutorials; press ↓ to the tutorial and Enter; it opens at its step.",
    start: "/",
    warm: [BATCHES],
    run: async (t) => {
      await t.type(SEARCH, "how do i make a batch for the laser", "Type a question in the search");
      await t.waitFor('[role="listbox"] :text("Make a batch on Shop Fab")');
      await t.caption("Pages & features, then Tutorials");
      await t.zoom('[role="listbox"]', { scale: 1.5 });
      await t.wait(2200);
      await t.press("ArrowDown", "↓ to the tutorial");
      await t.wait(900);
      await t.unzoom();
      await t.press("Enter", "Enter opens it at its step");
      await t.waitFor('main h1:has-text("Make a batch on Shop Fab")');
      await t.wait(2200);
    },
  },
  {
    id: "get-help/3",
    viewport: "pc",
    shot: "PC. Click Tutorials in the left panel; scroll past New here? Start with these and Browse by topic; click Making parts (To Fab), then a tutorial.",
    start: `/robots/${R}`,
    warm: ["/tutorials", "/tutorials/fab", BATCHES],
    run: async (t) => {
      await t.click('aside a[href="/tutorials"]', "Tutorials, in the left panel");
      await t.waitFor('main h2:has-text("New here? Start with these")');
      await t.caption("New here? Start with these");
      await t.wait(1600);
      await t.scrollTo('main h2:has-text("Browse by topic")');
      await t.caption("Browse by topic");
      await t.wait(1400);
      await t.click('main a[href="/tutorials/fab"]:has-text("Auto Layout")', "Making parts (To Fab)");
      await t.waitFor(`main a[href="${BATCHES}"]`);
      await t.wait(1200);
      await t.click(`main a[href="${BATCHES}"]`, "Then a tutorial");
      await t.waitFor('main h1:has-text("Make a batch on Shop Fab")');
      await t.wait(1800);
    },
  },
  {
    id: "get-help/4",
    viewport: "pc",
    shot: "PC. In a tutorial, click a step under In this tutorial, scroll to Related tutorials, then click Next →.",
    start: BATCHES,
    warm: ["/tutorials/fab/count-parts-made"],
    run: async (t) => {
      await t.click('main a[href="#step-3"]', "In this tutorial: jump to a step");
      await t.wait(1600);
      await t.scrollTo('main h2:text-is("Related tutorials")');
      await t.caption("Related tutorials: what to read next");
      await t.wait(1800);
      await t.click('main a:has-text("Next →")', "Next → walks the topic in order");
      await t.waitFor('main h1:has-text("Count parts")');
      await t.wait(1800);
    },
  },
]);
