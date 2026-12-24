import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/settings/page.tsx, SettingsView.tsx (TABS; MaterialsSettings, BoresSettings,
// ConditionsSettings with "Only for" / ConditionScopeButton, InlineName), actions.ts,
// src/components/settings/LayoutsDocumentSettings.tsx (Batch layouts).
export default tutorial({
  slug: "settings-lists",
  category: "team",
  title: "Find your way around Settings: materials, bores, conditions",
  summary:
    "What each Settings tab is for, and how to edit the short lists every picker uses: base materials, shaft bores, item conditions and each robot's Batch layouts document.",
  who: ["admin"],
  minutes: 3,
  keywords: [
    "settings",
    "settings tabs",
    "materials",
    "base materials",
    "add material",
    "rename material",
    "bores",
    "bore list",
    "hex",
    "conditions",
    "add condition",
    "condition colour",
    "only for",
    "batch layouts",
    "layouts document",
    "lists",
    "add a condition",
    "new condition",
  ],
  open: { href: "/settings?tab=materials", label: "Open Settings" },
  help: ["/settings?tab=materials", "/settings?tab=bores", "/settings?tab=conditions", "/settings?tab=layouts"],
  intro: `**Settings** is at the bottom of the left panel, for admins in **Edit** mode. Its tabs:

- **Inventory categories**: the shelf's categories and fields ([its own tutorial](/tutorials/team/settings-categories)).
- **Materials**, **Bores**, **Conditions**: short lists the pickers offer (below).
- **Map**: the shop map's zones, pictures and drawers ([its own tutorial](/tutorials/team/settings-map)).
- **Batch layouts**: each robot's Onshape document for batch layouts (below).
- **Backups** and **Recently deleted**: getting things back ([backups](/tutorials/team/backups-restore), [deleted](/tutorials/team/recently-deleted)).

Every change saves at once and reaches every picker and Claude's tools.`,
  steps: [
    {
      title: "Materials",
      body: `What things are made of: *Aluminum*, *7075-T6*, *Delrin*… Inventory's material fields offer these.

Type a new one in the box and press **+ Add material**. Click a name to rename it (press \`Enter\` to save, \`Esc\` to cancel): every item that has it is renamed too. **✕** takes it off the list; items that have it keep it.

> A BOM part's material is an inventory item (the actual plate or tube), so new stock is added in **Inventory**, not here.`,
      video: "settings-lists/1",
      shot: "PC. Settings → Materials: type “Titanium”, click + Add material; click the new name, change it to “Titanium Gr5”, press Enter.",
    },
    {
      title: "Bores",
      body: `Shaft bores, like *1/2" Hex* or *SplineXS*. Every field of kind **Global Bore list** (gears, sprockets, pulleys…) offers all of them. **+ Add bore**, rename and **✕** work like Materials, and change every such field at once.`,
      video: "settings-lists/2",
      shot: "PC. Settings → Bores: type ‘1/4\" Hex’, click + Add bore; the new bore appears in the grid.",
    },
    {
      title: "Conditions",
      body: `The state an item is in (*New*, *Used*, *Defective*…), shown by its colour on cards and in tables.

- Pick a colour and a name, then **+ Add condition**.
- Tap a condition's colour dot to change it, or its name to rename it.
- **Everywhere** / **Only for …**: tap it to offer the condition only on some groups or categories (for example *Damaged* only for Electrical). Items that already have it keep it.
- **✕** deletes it; items keep their stock, without a condition.`,
      video: "settings-lists/3",
      shot: "PC. Settings → Conditions: pick orange in the colour box, type “Needs repair”, click + Add condition; on it click Everywhere, tick Electrical & Control; the chip reads Only for Electrical.",
    },
    {
      title: "Batch layouts",
      body: `Each active robot can have an Onshape document where **Create layout in Onshape** builds its Fab batches' *Batch - name* assemblies. Paste a link to any tab of that document and press **Save**; after the page reloads, **Open ↗** opens it.

Leave it empty and each batch uses the document most of its parts come from.`,
      video: "settings-lists/4",
      shot: "PC. Settings → Batch layouts: paste an Onshape document link in Demo Bot's box, click Save; reload, and Open ↗ appears.",
    },
  ],
  tips: [
    "Renames reach every item at once, so fix a misspelt material here rather than item by item.",
    "Settings opens on the tab in its link (`/settings?tab=conditions`), handy to send to another admin.",
  ],
  troubleshoot: [
    {
      problem: "“Settings is available in Edit mode. Switch to Edit to open it.”",
      fix: "Pick **Edit** in the top bar. Settings isn't in the left panel for anyone else.",
    },
    {
      problem: "+ Add material (or bore, condition) stays grey",
      fix: "Type a name in the box first.",
    },
  ],
  related: ["settings-categories", "settings-map", "backups-restore"],
});
