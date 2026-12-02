import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/settings/page.tsx (Edit mode only), SettingsView.tsx (tabs),
// src/components/inventory/CategorySettings.tsx (groups, + New category, Name, Ends the item name,
// Group, Place for new items, fractions, Fields: kind, "In the name as", Only for, Hide, Delete,
// + Add field, ↑ / ↓, Delete category), src/app/(app)/inventory/actions.ts (deleteCategory error),
// src/config/inventory.ts (groups).
export default tutorial({
  slug: "settings-categories",
  category: "team",
  title: "Edit inventory categories and their fields",
  summary:
    "Add or change the shelf's categories (Bearings, Gears, Plates…) and the fields each one asks for. The fields build every item's name.",
  who: ["admin"],
  minutes: 4,
  keywords: [
    "settings",
    "inventory categories",
    "new category",
    "add category",
    "rename category",
    "delete category",
    "category fields",
    "add field",
    "specs",
    "item name",
    "naming",
    "field options",
    "dropdown options",
    "fractions",
    "pieces",
    "sheet",
    "default place",
    "category group",
  ],
  open: { href: "/settings", label: "Open Settings" },
  help: ["/settings"],
  intro: `**Settings** holds the team's lists. Only admins in **Edit** mode open it, from the bottom of the left panel. Its first tab, **Inventory categories**, decides how items on the shelf are sorted and named. Everything saves by itself: watch for **Saved** at the top right.`,
  steps: [
    {
      title: "Pick a category",
      body: `The categories sit in five groups: **COTS & Motion**, **Raw Stock**, **Hardware & Assembly**, **Electrical & Control** and **Shop & Machining Tools**. Tap a group to open it, then tap a category to edit it below.

To add one, type its name in **New category** and press **Add**. New categories start in Hardware & Assembly; change the group in the next step.`,
      video: "settings-categories/1",
      shot: "PC. As an admin in Edit: ☰ → Settings (Inventory categories tab). Open COTS & Motion, click Gears; the editor shows below. Then type “Pneumatics” in New category and click Add.",
    },
    {
      title: "Name, group and place",
      body: `- **Name**: the category as everyone sees it.
- **Ends the item name**: the word every item's name ends with, for example *Pulley*.
- **Group**: which of the five groups it's in.
- **Place for new items**: where new items go on the shop map, or **Where most of its items are**.
- **Allow fractions / pieces (¼ ⅓ ½ ⅔ ¾)**: for sheets and plates, counted in pieces.`,
      video: "settings-categories/2",
      shot: "PC. In the Pneumatics category: set Ends the item name to “Cylinder”, pick Group Hardware & Assembly → COTS & Motion, open Place for new items and pick a drawer; Saved shows top right.",
    },
    {
      title: "Add and set up fields",
      body: `Fields are what an item of this category asks for (Teeth, Bore, Length…). Press **+ Add field**, type its name, and pick its **Kind**:

- **Number** or **Text**;
- **Options**: a list to pick from; type each option and press \`Enter\`;
- **Material**: from the Materials tab, or only the few you tick;
- **Global Bore list**: every bore on the Bores tab, plus extra ones of its own.

When the first field is Options (a type), **Only for** shows a field only for one type.`,
      video: "settings-categories/3",
      shot: "PC. In Pneumatics: click + Add field, rename it “Stroke (mm)”, Kind Number; add another “Type”, Kind Options, type “Single acting” Enter, “Double acting” Enter.",
    },
    {
      title: "Decide how it goes in the name",
      body: `The small box after the kind is **In the name as**: how the value appears in the item's name. \`{}\` is the value, so \` {}T\` turns 36 into *36T*, and \`x{}\` sticks to the value before it (*25x50x2*). Leave it empty to keep a field out of the name.

Use the ↑ ↓ buttons (or drag a field by its handle) to change the fields' order, which is also their order in the name.`,
      video: "settings-categories/4",
      shot: "PC. On the Stroke (mm) field, type “ {}mm” in the In the name as box; move the Type field up with its arrow; then open Inventory → Pneumatics to show an item named with it.",
    },
    {
      title: "Hide, delete, reorder",
      body: `- **Hide** takes a field off the item windows; what items already have stays saved. **Show** brings it back.
- **✕** deletes a field, but only while no item uses it (otherwise hide it).
- **↑ Earlier in the list** / **↓ Later** move the category up or down its list.
- **Delete category** works only once its items have moved to other categories.`,
      video: "settings-categories/5",
      shot: "PC. Hover the ✕ of a used field to show “Items use this field; hide it instead”, click Hide instead; click ↓ Later once; point at Delete category without clicking.",
    },
  ],
  tips: [
    "Changes reach every inventory window, the Add box and Claude's tools at once, so check one item after a big change.",
    "Materials, bores, conditions, the map and backups are the other tabs: see [Find your way around Settings](/tutorials/team/settings-lists).",
  ],
  troubleshoot: [
    {
      problem: "“Settings is available in Edit mode. Switch to Edit to open it.”",
      fix: "Pick **Edit** in the top bar's Edit | CAD | Build switch. Not an admin? Settings isn't for you; ask an admin.",
    },
    {
      problem: "“N items are in this category. Move them first.”",
      fix: "Move those items to another category in Inventory (or delete them), then **Delete category** again.",
    },
    {
      problem: "A field's ✕ is grey",
      fix: "Some items have a value in that field. Press **Hide** instead.",
    },
  ],
  related: ["settings-lists", "settings-map"],
});
