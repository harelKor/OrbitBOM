import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";

// Only step 6 is filmed on OrbitParts; the others ("onshape:" shots) are recorded by hand in
// Onshape. The Demo Bot gets both models for it (demoModel.ts: the sandbox robot stands in for each).
const CAD = `/robots/${DEMO_IDS.robot}/cad-review`;

export default clips([
  {
    id: "basepart-final/6",
    viewport: "pc",
    shot: "PC. /dev/cad-review (or the demo robot's CAD page with both models built): click Basepart in the Basepart | Final switch, wait for the model, click Final again.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page, { basepart: true }),
    run: async (t) => {
      try {
        await t.waitFor('button[aria-label="View options"]');
        const basepart = 'button[role="radio"]:text-is("Basepart"):visible';
        await t.zoom(basepart, { scale: 1.5 });
        await t.click(basepart, "Basepart: the early design, for 3D and comments");
        await t.wait(700);
        await t.unzoom();
        await t.waitFor('button[aria-label="View options"]');
        await t.wait(2000);
        await t.click('button[role="radio"]:text-is("Final"):visible', "Final: the assembly the BOM comes from");
        await t.waitFor('button[aria-label="View options"]');
        await t.wait(2000);
      } finally {
        await endDemoModel();
      }
    },
  },
]);
