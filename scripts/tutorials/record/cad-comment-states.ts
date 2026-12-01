import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";

// The Demo Bot's CAD page (its 3D: the sandbox robot standing in, demoModel.ts) with the seed's
// comments: the whole robot's and the rollers' Open, the front rail's On it, the pivot's and the
// gusset's To check (seed.ts seedReviews).
const R = DEMO_IDS.robot;
const CAD = `/robots/${R}/cad-review`;
const COMMENTS = "div[data-comments]";
const card = (text: string) => `${COMMENTS} li:has-text("${text}")`;
// A status choice in the pill's open list (the list is the newest popover on the page).
const choice = (t: { page: import("playwright-core").Page }, label: string) => t.page.locator(`button:has(> span > span.font-semibold:text-is("${label}"))`).last();

export default clips([
  {
    id: "cad-comment-states/1",
    reseed: true,
    viewport: "pc",
    as: "cad",
    shot: "PC. Demo robot CAD page, an Open comment: click its status pill, pick On it; the card shows Demo CAD is on it.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        const c = card("frame perimeter");
        await t.zoom(c, { scale: 1.5 });
        await t.click(`${c} button:has-text("Open")`, "Tap the comment's status pill");
        await t.wait(900);
        await t.click(choice(t, "On it"), "Pick On it");
        await t.waitFor(`${c} >> text=Demo CAD is on it`);
        await t.caption("Your name is on it: nobody starts the same fix");
        await t.wait(2500);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-comment-states/2",
    viewport: "pc",
    as: "cad",
    shot: "PC. Click an On it comment's status pill and pick To check; it moves to the To check box. Then open the demo system's Commit window (N changes waiting chip) and point at the Open comments list with its ticks; close without committing.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        const c = card("front rail");
        await t.click(`${c} button:has-text("On it")`, "Fixed it? Tap the pill");
        await t.wait(900);
        await t.click(choice(t, "To check"), "Pick To check");
        await t.waitFor(`${COMMENTS} div:has(> div :text-is("To check")) >> text=front rail`).catch(() => {});
        await t.wait(1000);
        await t.scrollTo(card("front rail"));
        await t.caption("It moves to the To check box");
        await t.wait(2000);
        await t.click('button:text-is("Isolate") >> nth=0', "Or tick them off when you commit: isolate the system");
        await t.waitFor('button:has-text("waiting in Onshape")');
        await t.click('button:has-text("waiting in Onshape")', "Open its Commit window");
        await t.waitFor('dialog[open] :text("Open comments")');
        const side = 'dialog[open] aside';
        await t.zoom(side, { scale: 1.4 });
        await t.hover(`${side} label >> nth=0`, "Tick the comments this version fixes");
        await t.wait(2200);
        await t.unzoom();
        await t.press("Escape", "Close it without committing");
        await t.wait(1200);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-comment-states/3",
    viewport: "pc",
    as: "mentor",
    shot: "PC. Signed in as a mentor on the demo robot: point at To check · waiting for you; press ✓ Done on one comment; on another, open its pill, pick On it, type a reason and press Send back.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        const box = `${COMMENTS} :text("To check · waiting for you")`;
        await t.scrollTo(box);
        await t.hover(box, "Mentors: To check · waiting for you");
        await t.wait(1600);
        const pivot = card("hex key reach");
        await t.click(`${pivot} button:has-text("✓ Done")`, "✓ Done approves it");
        await t.wait(1600);
        const gusset = card("gusset's inner corner");
        await t.scrollTo(gusset);
        await t.click(`${gusset} button:has-text("To check")`, "Not right yet? Tap the pill");
        await t.wait(800);
        await t.click(choice(t, "On it"), "Pick an earlier status");
        const note = 'textarea:near(:text("why isn"))';
        await t.waitFor('text=/why isn.t it done yet/');
        await t.type(t.page.locator("textarea").last(), "The inner corner is still sharp: round it to 5 mm.", "Say why");
        await t.click('button:text-is("Send back")', "Send back");
        void note;
        await t.wait(2200);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-comment-states/4",
    viewport: "pc",
    shot: "PC. Demo robot CAD page: open the comments funnel, pick To check, then Done, then back to Open + On it.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        const funnel = `${COMMENTS} [aria-label^="State filter:"]`;
        const option = (label: string) => `[role="listbox"][aria-label="State filter"] button:has-text("${label}")`;
        await t.zoom(`${COMMENTS}`, { scale: 1.3 });
        await t.click(funnel, "The funnel: which comments show");
        await t.click(option("To check"), "To check");
        await t.wait(1800);
        await t.click(funnel);
        await t.click(option("Done"), "Done");
        await t.wait(1800);
        await t.click(funnel);
        await t.click(option("Open + On it"), "Back to Open + On it");
        await t.wait(1800);
      } finally {
        await endDemoModel();
      }
    },
  },
]);
