import { clips } from "../api";

// Only step 4 is filmed on OrbitParts; the others ("onshape:" shots) are recorded by hand in
// Onshape. The 3D sandbox with its Geometry sketch (/dev/viewer?sketches=1).
export default clips([
  {
    id: "geometry-sketches/4",
    viewport: "pc",
    shot: "PC. /dev/viewer with a sketch in the sample model (or the demo robot's Basepart on the CAD page): press Shift+H to hide the sketch lines, Shift+H again to bring them back, click one sketch line so it turns orange.",
    start: "/dev/viewer?sketches=1",
    prepare: async ({ page }) => {
      await page.locator('button[aria-label="View options"]').waitFor();
      await page.waitForTimeout(1500);
    },
    run: async (t) => {
      await t.hover({ x: 640, y: 430 }, "The Geometry sketches: lines in the 3D view");
      await t.wait(1600);
      await t.press("Shift+KeyH", "Shift+H hides them");
      await t.wait(1600);
      await t.press("Shift+KeyH", "Shift+H again brings them back");
      await t.wait(1600);
      await t.click(SKETCH_LINE, "Click a line: it's picked, orange");
      await t.wait(2200);
    },
  },
]);

// A point on one of the sketch's lines as the sandbox first shows it (probe).
const SKETCH_LINE = { x: 250, y: 417 };
