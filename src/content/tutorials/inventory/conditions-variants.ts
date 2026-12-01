import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/Variants.tsx (VariantDots, useVariantStep "Take from" / "Add to",
// VariantsSection "+ Add variant", note, ✕), InventoryPopup.tsx (condition pill, SeasonBox "New"),
// ConditionSelect.tsx, ItemCard.tsx (left edge colour, condition tag → /inventory/condition/<id>),
// src/lib/inventory/variants.ts (uncounted conditions, variantsAllowed, conditionsFor),
// src/app/(app)/inventory/condition/[conditionId]/page.tsx.
export default tutorial({
  slug: "conditions-variants",
  category: "inventory",
  title: "Conditions and variants: new, worn, defective",
  summary:
    "Say what state an item is in (New, Worn, Defective…), and when the shelf holds the same item in several states, keep a count for each one. Defective ones are shown but never counted as stock.",
  who: ["build", "cad"],
  minutes: 3,
  keywords: [
    "condition",
    "conditions",
    "new",
    "used",
    "worn",
    "broken",
    "broke",
    "defective",
    "mark as defective",
    "mark as broken",
    "damaged",
    "bad",
    "variant",
    "variants",
    "add variant",
    "mixed condition",
    "not counted",
    "condition colour",
    "item condition",
  ],
  open: { href: "/inventory", label: "Open Inventory" },
  help: ["/inventory/condition/*"],
  intro: `Every item can carry a **condition**. Its colour shows on the card's left edge and as a tag on the picture. Tap that tag to see every item in the same condition.

When some of an item are new and some are worn, don't make two items: give it **variants**, one per condition, each with its own count.

> Changing conditions and variants needs the Build Team or the CAD Team. Admins edit the list of conditions in Settings.`,
  steps: [
    {
      title: "Set an item's condition",
      body: `Open the item. In the row of tags under the picture, tap the condition (or the dashed **Condition** tag when it has none) and pick one. It saves right away.

Only the conditions that fit the item's category are offered.`,
      video: "conditions-variants/1",
      shot: "Phone. Open a bearing item, tap the dashed Condition tag, pick Worn; the tag turns its colour and the card's left edge matches after closing.",
      phone: true,
    },
    {
      title: "Defective takes it out of the count",
      body: `Picking a condition marked as not counted (usually **Defective**) moves the whole stock into a Defective variant. It stays visible on the item, but counts toward nothing: not the stock, not the season need, not what to order. So a box of broken parts never hides a shortage.`,
      video: "conditions-variants/2",
      shot: "Phone. In a motor item with 3 in stock, tap the condition tag and pick Defective; the count goes to 0 and a Defective row shows 3 “not counted”.",
      phone: true,
    },
    {
      title: "Several conditions on one shelf: + Add variant",
      body: `Under the count, tap **+ Add variant**. The first time, the stock you had becomes one variant in the item's condition, and a new variant is added in another condition with 0.

Each variant row has:

- its condition (tap to change it);
- **−** count **+** (tap the count to type it);
- a short **Note** (*bent flange*);
- **✕** to remove it.

The item's count is the sum of its counted variants.`,
      video: "conditions-variants/3",
      shot: "Phone. Open a gear with 5 New, tap + Add variant; a New 5 row and a Worn 0 row appear; tap + twice on Worn and type “scratched” in its Note.",
      phone: true,
    },
    {
      title: "− and + on a card with variants",
      body: `A card with variants shows coloured dots with each variant's count instead of one condition tag. When it has more than one counted variant, tapping **−** or **+** opens a small menu that asks which one: **Take from** or **Add to** the New, Worn… variant. With only one counted variant, the tap goes straight to it.`,
      video: "conditions-variants/4",
      shot: "Phone. On the gear's card (dots: 5 New, 2 Worn), tap −; the Take from menu shows both; tap Worn; the dots read 5 and 1.",
      phone: true,
    },
    {
      title: "Season needs: how many must be New",
      body: `An item with variants has a second box beside **Season needs**: **New**. Type how many of the season's need must be in new condition. The item is short when either number isn't met.`,
      video: "conditions-variants/5",
      shot: "Phone. In the gear's window, type 6 in Season needs and 4 in New; the window shows how many are short.",
      phone: true,
    },
  ],
  tips: [
    "Raw Stock (plates, tubes, shafts, filament) has no variants: its pieces already cover offcuts and sizes.",
    "Which conditions exist, their colours, and which categories each one is offered for are set by admins in **Settings**. See [Find your way around Settings](/tutorials/team/settings-lists).",
    "On a PC, **Any condition** beside the search box shows only the items in one condition; on a phone it's in **Filters**.",
  ],
  troubleshoot: [
    {
      problem: "I can't find + Add variant",
      fix: "Raw Stock and sheet items don't have variants, and read-only members don't see the button. Everyone else finds it under the count in the item's window.",
    },
    {
      problem: "The condition I want isn't in the list",
      fix: "Some conditions are only offered for certain categories. Ask an admin to add it, or to let it be used for this category, in **Settings**.",
    },
    {
      problem: "The count dropped to 0 after I picked Defective",
      fix: "That's on purpose: Defective isn't counted. If only some are broken, tap the Defective row's condition and pick the real one, then tap **+ Add variant**, set the new row to Defective and type how many are broken in each row.",
    },
  ],
  related: ["item-window", "change-stock", "short-for-season"],
});
