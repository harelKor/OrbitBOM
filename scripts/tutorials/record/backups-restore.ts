import { clips, type Point, type Tape } from "../api";
import { robotsPanel } from "../inventory";

// The list is the seed's made-up nightly copies (seed.ts seedBackups): there's no file behind
// them, as R2 isn't set up locally. So backups-restore/2 (Back up now, Download) and /4 (a real
// restore) aren't recorded: both read or write the files in R2.
const RESTORE = 'dialog[open]:has(h2:text-is("Restore from backup"))';
// The left part of a full-width row (the date, the file and its size), where a zoom should look.
const leftOf = async (t: Tape, target: string): Promise<Point> => {
  const b = (await t.page.locator(target).first().boundingBox())!;
  return { x: b.x + 300, y: b.y + b.height / 2 };
};

export default clips([
  {
    id: "backups-restore/1",
    viewport: "pc",
    shot: "PC. As an admin in Edit: ☰ → Settings → Backups; the list of nightly copies shows.",
    start: "/",
    warm: ["/settings?tab=backups"],
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click('aside a[href="/settings"]', "Settings, in the left panel");
      await t.click('main button[role="tab"]:text-is("Backups")', "Backups");
      await t.waitFor("main ul li:has(button:text-is('Download'))");
      await t.caption("A copy every night, newest first");
      await t.zoom(await leftOf(t, "main ul li"), { scale: 1.5 });
      await t.wait(2000);
      await t.unzoom();
      await t.caption("The last 30 days are kept");
      await t.wait(2400);
    },
  },
  {
    id: "backups-restore/3",
    viewport: "pc",
    shot: "PC. Click Restore… on yesterday's copy; the Restore from backup window shows; tick BOM, untick Inventory; point at Also remove what was added since and the orange note; click Cancel.",
    start: "/settings?tab=backups",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click('main ul li >> nth=1 >> button:text-is("Restore…")', "Restore… on yesterday's copy");
      await t.waitFor(RESTORE);
      await t.caption("Tick what goes back");
      await t.wait(1000);
      await t.click(`${RESTORE} label:has(span:text-is("BOM")) input`, "BOM");
      await t.click(`${RESTORE} label:has(span:text-is("Inventory")) input`, "Inventory stays as it is now");
      await t.wait(800);
      await t.hover(`${RESTORE} label:has-text("Also remove what was added since")`, "Things added since stay, unless you tick this");
      await t.wait(2200);
      await t.zoom(`${RESTORE} p.rounded-md`, { scale: 1.5 });
      await t.caption("A copy of now is saved first, to undo it");
      await t.wait(2800);
      await t.unzoom();
      await t.click(`${RESTORE} button:text-is("Cancel")`, "Cancel");
      await t.wait(1200);
    },
  },
]);
