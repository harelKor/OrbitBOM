import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/map/FindButton.tsx ("Where is it?", the 2.5 s flight), ShopMap.tsx (zoom
// buttons, "Whole map", "Look inside →", "↩ Floor plan", "Back", drawer tag slider, the Bar with
// "Show these items" and the item names, doors / walk in 360° zones), src/components/inventory/InventoryView.tsx
// (docked map on a computer, Map button on phones, ?loc= place chip with ✕), ItemCard.tsx and
// InventoryPopup.tsx (map icon, "Move to another place"), LocationPicker.tsx ("Choose a place",
// "Choose this drawer", "Anywhere in this zone"), src/lib/inventory/places.ts (Drawer / Shelf / Bin / Zone),
// src/app/(app)/inventory/location/[locationId]/page.tsx (redirects to ?loc=).
export default tutorial({
  slug: "shop-map",
  category: "inventory",
  title: "Find an item on the shop map",
  summary:
    "Every item has a place in the shop: a zone on the floor plan and a drawer, shelf or bin in that zone's photo. The map icon flies you there, and the map also shows everything stored in one place.",
  who: ["everyone"],
  minutes: 4,
  keywords: [
    "where is",
    "where is it",
    "where are the screws",
    "where do we keep",
    "find item",
    "locate",
    "which drawer",
    "which shelf",
    "location",
    "place",
    "map",
    "shop map",
    "floor plan",
    "workshop",
    "zone",
    "drawer",
    "360",
    "panorama",
    "door",
    "move to another place",
    "screw",
  ],
  open: { href: "/inventory", label: "Open Inventory" },
  help: ["/inventory?loc", "/inventory/location/*"],
  intro: `The **shop map** is a floor plan of the workshop. Each coloured outline is a **zone** (a cabinet wall, the electronics corner…). Zoom in and you step into a photo of that zone, where every **drawer**, **shelf** and **bin** is a box showing what's stored in it.

> The map shows no names on purpose: you find things by where they are, the way you would in the shop.`,
  steps: [
    {
      title: "Tap the map icon: it flies you there",
      body: `On an item's card (the M5 screws, say) or in its window, tap the small **map icon**. A window opens on the whole floor plan, then flies to the item's zone, into its photo, and onto its drawer, all in two or three seconds. The drawer is lit up.

Then just go to that spot in the shop.`,
      video: "shop-map/1",
      shot: "Phone. On an M5 screw card, tap the map icon; the Where is it? window flies from the floor plan into the zone photo and lights the drawer; hold 2 s on the drawer.",
      phone: true,
    },
    {
      title: "Move around the map",
      body: `- **Zoom**: pinch (phone), the mouse wheel (PC), or the **+** / **−** buttons. **⟲** shows the whole map.
- Zoom in on a zone and the floor plan tilts away as the zone's photo stands up in front of you. Zoom out to go back, or tap **↩ Floor plan**.
- Tap a zone on the floor plan to step into its photo. (Back on the floor plan with **↩ Floor plan**, its bar has **Look inside →**.)
- The slider in the corner fades the drawer boxes, so you can see the real drawers behind them.`,
      video: "shop-map/2",
      shot: "Phone. In the map window, pinch out from the floor plan into a zone until its photo stands up; drag the drawer slider left and back; tap ↩ Floor plan; tap a zone, then Look inside →.",
      phone: true,
    },
    {
      title: "360° zones and doors",
      body: `Some zones are a 360° photo. Inside one you stand in the middle: drag to look around, pinch to zoom.

A round white arrow in the photo is a door to the next zone: tap it and you walk through, like on a street map. **Back** (top left) walks you back to where you came from.`,
      video: "shop-map/3",
      shot: "Phone. Step into a 360° zone, drag to turn around, tap a round door arrow; the next zone's picture comes in; tap Back.",
      phone: true,
    },
    {
      title: "See everything in one place",
      body: `Tap a drawer, shelf or bin (or a whole zone) on the map. A bar at the bottom shows how many items are there (how many are short, in red) and, for a drawer, their names.

Tap **Show these items**: the window closes and Inventory shows only what's in that place, with a coloured chip beside the search box. Tap the chip's **✕** to see everything again.`,
      video: "shop-map/4",
      shot: "PC. On Inventory, click the docked map's floor to open it as a window, step into a zone, click a drawer; the bar lists its items; click Show these items; the page filters and a chip with ✕ shows; click ✕.",
    },
    {
      title: "Put an item in another place",
      body: `Moved something to another drawer? Open the item and tap its map icon. Under the map, tap **Move to another place**: the map opens in pick mode. Tap a zone, step into its photo and tap the drawer: the tap chooses it (or pick **Anywhere in this zone**).

Items with no place yet get one from the pencil's form, under **Place**.`,
      video: "shop-map/5",
      shot: "Phone. In an item window tap the map icon, tap Move to another place, step into a zone, tap a shelf, tap Choose this shelf; the window shows the new place.",
      phone: true,
    },
  ],
  tips: [
    "On a PC the map sits above the Inventory page; click its empty floor to open it big. On a phone, tap **Map** beside the search box.",
    "Zones, their photos and the drawer boxes are drawn by admins in **Settings → Map**. See [Set up the shop map](/tutorials/team/settings-map).",
    "Moving many items at once is quicker with a long press on the list: see [Move, edit or delete items](/tutorials/inventory/move-delete-items).",
  ],
  troubleshoot: [
    {
      problem: "There's no map icon on the card",
      fix: "The item has no place yet (or it's Raw Stock, whose cards leave the icon out). Open the item, tap the pencil and set its **Place**.",
    },
    {
      problem: "“No zones yet. Admins draw them in Settings → Map.”",
      fix: "The floor plan hasn't been drawn yet. Ask an admin.",
    },
    {
      problem: "“That's a door to another zone, not a place for items: pick a drawer, shelf or bin.”",
      fix: "In a 360° zone, door boxes lead to other zones. Pick a real drawer, shelf or bin for the item.",
    },
    {
      problem: "The page shows only a few items",
      fix: "A place filter is on: there's a coloured chip with ✕ beside the search box. Tap ✕.",
    },
  ],
  related: ["browse-inventory", "item-window", "move-delete-items"],
});
