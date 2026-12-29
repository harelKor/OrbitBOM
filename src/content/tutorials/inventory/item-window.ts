import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/InventoryPopup.tsx (ItemBody: picture, cart, ⋮ ItemMenu, chips,
// Stepper, SeasonBox, VariantsSection, CotsOrderBox, ItemNotesBox, specs, NeededBy, ProductSearch,
// HistorySection, pencil → ItemForm with Delete; the title's GoToButton; ?item= in the address),
// SeasonTag.tsx, ConditionSelect.tsx, NeededBy.tsx, ItemPage.tsx (/inventory/item/<id>).
export default tutorial({
  slug: "item-window",
  category: "inventory",
  title: "Everything in an item's window",
  summary:
    "Tap any item and its window opens: the count, where it lives, its condition, notes, specs, where to buy it, the robot parts that use it and its history. Most things change right there.",
  who: ["everyone"],
  minutes: 4,
  keywords: [
    "item window",
    "item details",
    "open item",
    "item popup",
    "notes",
    "note",
    "photo",
    "picture",
    "take photo",
    "product link",
    "store link",
    "vendor",
    "price",
    "used in",
    "needed by",
    "currently in",
    "which parts use",
    "history",
    "edit item",
    "rename item",
    "specs",
    "season tag",
    "2026",
    "2027",
  ],
  open: { href: "/inventory", label: "Open Inventory" },
  help: ["window:item", "/inventory/item/*"],
  intro: `An item's window opens from its card, a search result, a part's material pill or a robot's inventory, without leaving the page you're on. The address gets *?item=…*, so **Back** closes it and you can send the link to a teammate.

> Anyone can read it. Changing things needs the Build Team or the CAD Team.`,
  steps: [
    {
      title: "The top: picture, name and tags",
      body: `The window's title is the item's name. When the item has a store link, the name is blue and opens the store's page. The arrow beside it closes the window and shows the item on its category page.

Under the picture is a row of tags:

- the **category** (opens its page);
- the **season tag**: green **2027** means checked for this season, red **2026** means still from last season's list. Tap it to flip;
- the **condition** (New, Worn…): tap it to pick another;
- the **map icon**: where it lives (see [Find an item on the shop map](/tutorials/inventory/shop-map)).`,
      video: "item-window/1",
      shot: "Phone. Tap a gear card; the window opens. Point at the blue name, tap the 2026 season tag so it turns green 2027, tap the condition tag and pick Worn.",
      phone: true,
    },
    {
      title: "The count and Season needs",
      body: `The big number is how many are on the shelf, with **−** and **+** beside it. Tap the number to type the real count.

**Season needs** is how many the team wants on the shelf this season. Type it and tap away. It is for the whole season: sheets that batches already cut count toward it (*3 already cut*). When the shelf has fewer, the item counts as short: it shows *N short* in red and joins **Short for Season** (see [Short for the season and the robots](/tutorials/inventory/short-for-season)).`,
      video: "item-window/2",
      shot: "Phone. In the gear's window, tap + once, then tap the Season needs box, type 6 and tap away; the red “4 short” appears.",
      phone: true,
    },
    {
      title: "Notes, specs and Needed by",
      body: `The yellow **Notes** box is for whoever takes or orders this next (*Only 2 have the long hub*). Type and tap away to save.

Under it are the item's specs (bore, teeth, size…). **Needed by** lists the robot parts still waiting for this item, by robot and system. Once a part is In Stock it moves to **Currently in**. Tap a part to open it.`,
      video: "item-window/3",
      shot: "Phone. Type a note in Notes, tap away. Scroll to Needed by (3), tap a part so its window opens; close it.",
      phone: true,
    },
    {
      title: "Photo and store link: the ⋮ menu",
      body: `The **⋮** on the picture has **Take photo** (opens the phone's camera), **Upload photo** and **Delete photo**. Once the item has a store link, it also has **Edit link** and **Unlink** for each link.

An item with no link yet has a search box at the bottom of the window: search the team's stores or paste a product link, and press **Link**. Its price comes along.`,
      video: "item-window/4",
      shot: "Phone. Tap ⋮ on the picture, tap Take photo, take a picture of the part; the new photo shows. Then on an unlinked item, type in the bottom search box and tap a store result.",
      phone: true,
    },
    {
      title: "History and the pencil",
      body: `**History** at the bottom lists every change and past order.

The pencil beside it opens the full form: name, category, specs, quantity, place, condition, photo, store links and price. Press **Save** when done. The form also has **Delete**, which sends the item to Recently deleted (see [Move, edit or delete items](/tutorials/inventory/move-delete-items)).`,
      video: "item-window/5",
      shot: "PC. In an item window, open History, then click the pencil; change the name, click Save; the window shows “Saved.”",
    },
  ],
  tips: [
    "A cart button on the picture means the item is short: tap it to send what's missing to **Released**, the first of the order pages. Orange means it's already on order; tap it to see the order.",
    "When the window is opened from an order card, it also shows the order's status, amount and delivery date.",
    "There's also a full page for each item (*/inventory/item/…*) with the parts that use it and **Possible matches**: COTS parts that look like this item, which admins can link to it.",
  ],
  troubleshoot: [
    {
      problem: "“This item isn't in the inventory anymore. It was deleted, or the link is wrong.”",
      fix: "Someone deleted it, or the link was cut short. An admin can bring a deleted item back from **Settings → Recently deleted** within 30 days.",
    },
    {
      problem: "“Couldn't save: …” at the top of the window",
      fix: "The change didn't reach the server (often no signal), so the window shows the item as it was. Try again once you're online.",
    },
    {
      problem: "“This picture comes from a BOM part's CAD, so there's no photo to delete.”",
      fix: "The picture was drawn from a linked part's 3D model. Take a photo with **Take photo** to replace it.",
    },
  ],
  related: ["change-stock", "conditions-variants", "shop-map", "short-for-season"],
});
