import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/AddBox.tsx (placeholder, "Already on the shelf", smart typing
// "Add “…”" / "Customize specs…", "Create “…” as new item", Products from the stores, "Search the
// web", "Read this product link", "+ Add without searching", the Added popup with Go to item / Edit /
// "+ Add a different item"), ItemForm.tsx (Category groups, fields, Name *, Quantity / Sheets, Place,
// Condition, Photo, Product, "Add to inventory", "Check the size"), photo.tsx, src/lib/inventory/quick.ts,
// src/config/apiLimits.ts (serper-web 40 a day), src/app/(app)/inventory/actions.ts (saveItem, readProductLink).
export default tutorial({
  slug: "add-item",
  category: "inventory",
  title: "Add an item to the inventory",
  summary:
    "Put something new on the shelf: type what it is (or paste a store link), check it isn't there already, fill in the few details the category asks for, and add it.",
  who: ["build", "cad"],
  minutes: 4,
  keywords: [
    "add item",
    "new item",
    "create item",
    "add to inventory",
    "add to shelf",
    "put on the shelf",
    "register",
    "product link",
    "paste link",
    "store link",
    "amazon",
    "rev",
    "wcp",
    "andymark",
    "search the web",
    "quantity",
    "add without searching",
    "customize specs",
  ],
  open: { href: "/inventory", label: "Open Inventory" },
  help: ["window:add-item"],
  intro: `The box at the top of **Inventory** both finds and adds. On a team, it says *Add an item: type a name or paste a link*. As you type, it shows what's already on the shelf first, so the team doesn't end up with the same item twice.

> Adding needs the Build Team or the CAD Team. On a phone you can also [scan the part](/tutorials/inventory/scan-item).`,
  steps: [
    {
      title: "Type what it is",
      body: `Tap the box and type the item the way you'd say it: *608 bearing*, *36t htd 1/2 hex pulley*, *M5 x 20 socket screw*. A list opens under the box:

- **Already on the shelf**: items that match. If it's there, tap it and use **+** instead of adding it again.
- When OrbitParts understood the words, a line like **Add “36T HTD Pulley…”**: tap it to add it in one tap, or **Customize specs…** to check the details first.
- Otherwise **Create “…” as new item** opens the form with your words as the name.`,
      video: "add-item/1",
      shot: `Phone. Inventory: tap the box, type "36t htd 1/2 hex pulley"; the list shows Already on the shelf (empty), the Add “…” line and Customize specs…; tap Customize specs….`,
      phone: true,
    },
    {
      title: "Or pick it from a store",
      body: `After a short pause the list also shows **Products** from the team's stores. The same product sold by several stores is one row: tap the row for the cheapest store, or tap a store's name to pick that one. The form opens with its name, store link, price and picture.

Nothing useful? **Search the web** looks further (a few times a day for the whole team), or open one of the stores under **Also look on** and paste the product's link into the box.`,
      video: "add-item/2",
      shot: `PC. Type "falcon 500" in the box, wait for Products, click a store button on one product; the form opens filled with name, link, price and photo.`,
    },
    {
      title: "Or paste a product link",
      body: `Copy the product page's address from the store's site and paste it in the box. Tap **Read this product link** (or press Enter): OrbitParts reads the page's name, price and photo and opens the form with them.`,
      video: "add-item/3",
      shot: "PC. Paste a store product URL into the box, click Read this product link (“Reading the page…”), the form opens with the name, price and picture filled in.",
    },
    {
      title: "Fill in the form",
      body: `On a PC the form opens under the box; on a phone it slides up from the bottom (**Add an item**).

1. **Category**: tap a group (COTS, Raw Stock, Hardware…), then the category. It may already be picked.
2. Its fields (bore, teeth, size…): tap a choice or type. The **Name** builds itself from them; type over it if you like.
3. **Quantity** (or **Sheets** for plates and tubes): how many you're putting on the shelf. It starts at 0.
4. **Place**: where it lives, picked on the shop map. It starts on the shelf where that category usually goes.
5. **Condition**, if it isn't new.`,
      video: "add-item/4",
      shot: "Phone. In the Add an item sheet: tap Gears, pick 36 in Teeth and 1/2 hex in Bore; the name fills in; tap + three times; tap Place and pick a drawer on the map.",
      phone: true,
    },
    {
      title: "Add a photo and the store link",
      body: `Under **Photo**, **Take photo** opens the phone's camera; **Upload** picks a picture you have. A store's picture is used when you don't add your own.

Under **Product**, search the stores or paste a link, and type the price in **$ each** if it's missing. You can add more than one store.`,
      video: "add-item/5",
      shot: "Phone. In the sheet, tap Take photo and photograph the pulley; the preview shows. Type a price in $ each.",
      phone: true,
    },
    {
      title: "Add it, then the next one",
      body: `Press **Add to inventory**. The item shows at the top of the list right away, glowing, while it saves. A card pops up at the bottom:

- the **arrow** takes you to the item on its page;
- **Edit** opens its window;
- **+ Add a different item** opens a fresh form in the same category and place, for when you're adding a box of things.`,
      video: "add-item/6",
      shot: "Phone. Tap Add to inventory; the new card glows at the top; the Added card shows at the bottom; tap + Add a different item; a fresh form opens.",
      phone: true,
    },
  ],
  tips: [
    "Don't want the suggestions? **+ Add without searching** under the box opens the form straight away.",
    "Pressing Enter in the box only searches; it never adds by mistake.",
    "Plates, tubes and shafts need their size: X, Y and the wall (X the bigger side).",
  ],
  troubleshoot: [
    {
      problem: "“Check the size”: Fill in … a Raw Stock item needs its X, Y and wall",
      fix: "Raw Stock items need their full size. Fill in the fields it names. If it says Y can't be bigger than X, swap them: the bigger side goes in X.",
    },
    {
      problem: "“Couldn't read that page: … You can still fill it in.”",
      fix: "Some stores block reading their pages. The form opens with just the link; type the name and price yourself.",
    },
    {
      problem: "“Today's web searches are used up; try again tomorrow.”",
      fix: "The team's free web searches for today are spent. Use the store results, or paste a product link instead.",
    },
    {
      problem: "“No store result for that.”",
      fix: "Try other words (the part number often works), or open a store from **Also look on** and paste the product's link.",
    },
    {
      problem: "The box only searches; there's no add list",
      fix: "You're read-only until you're on a team. Pick your team on **Profile**, or ask an admin on **Members**.",
    },
  ],
  related: ["scan-item", "browse-inventory", "item-window", "shop-map"],
});
