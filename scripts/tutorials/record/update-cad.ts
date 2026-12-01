import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";

// Only step 5 is filmed on OrbitParts; the others ("onshape:" shots) are recorded by hand in
// Onshape. The Intake's tree (seed.ts seedCad): V4 with the sub-version V4 v1 from Update CAD, then
// its BOM releases. Its 3D is the sandbox robot standing in (demoModel.ts).
const INTAKE = `/robots/${DEMO_IDS.robot}/cad-review?system=${DEMO_IDS.system("intake")}`;
const node = (name: string) => `main div.flex.items-start:has(> button span.font-mono:text-is("${name}"))`;

export default clips([
  {
    id: "update-cad/5",
    viewport: "pc",
    shot: "PC. Demo robot's CAD page, a system isolated, version tree open: point at the newest entry and its V12 v1 branch, tap it so the 3D shows that version, open its ⋮ menu and pick Commit window; the read-only window shows; close it.",
    start: INTAKE,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.waitFor('button[aria-label="View options"]');
        await t.zoom(node("V4"), { scale: 1.5 });
        await t.hover(node("V4"), "The newest: V4, from Update CAD");
        await t.wait(1600);
        const sub = 'main button:has-text("V4 v1")';
        await t.hover(sub, "Its sub-version V4 v1 hangs off it");
        await t.wait(1600);
        await t.unzoom();
        await t.click(sub, "Tap it: the 3D shows that version");
        await t.waitFor("text=/Viewing V4 v1/");
        await t.wait(2200);
        await t.click('main svg[aria-label="V4 v1: more"]', "⋮ → Commit window");
        await t.click('button:text-is("Commit window")');
        await t.waitFor("dialog[open]");
        await t.caption("What that update changed, read-only");
        await t.wait(2800);
        await t.press("Escape", "Close it");
        await t.wait(1200);
      } finally {
        await endDemoModel();
      }
    },
  },
]);
