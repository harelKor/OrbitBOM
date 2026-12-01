import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/settings/MapSettings.tsx (floor plan: + Draw a zone, Finish, Undo corner,
// "not drawn"; zone panel: name, Delete zone, Add / Replace picture, Looks, 360° panorama, spot
// kinds, Leads to, Delete; System drawers from Ready for QA on), src/lib/inventory/places.ts
// (SPOT_KINDS, panorama, doors hold nothing), src/app/(app)/settings/mapActions.ts.
export default tutorial({
  slug: "settings-map",
  category: "team",
  title: "Set up the shop map: zones, pictures and drawers",
  summary:
    "Draw the shop's zones on the floor plan, give each a picture taken from where you stand, pin its drawers, shelves and bins on it, and pick each system's drawer for finished parts.",
  who: ["admin"],
  minutes: 5,
  keywords: [
    "shop map",
    "map settings",
    "edit map",
    "floor plan",
    "draw zone",
    "new zone",
    "zone picture",
    "photo of zone",
    "pin drawer",
    "add drawer",
    "add shelf",
    "add bin",
    "spots",
    "places",
    "locations",
    "360",
    "panorama",
    "door",
    "system drawers",
  ],
  open: { href: "/settings?tab=map", label: "Open Settings → Map" },
  help: ["/settings?tab=map"],
  intro: `The shop map is how members find where things are: zoom into a zone, see its picture, and the drawer lights up. This tutorial is the admin side: building the map in **Settings → Map** (Edit mode). Everything saves at once.

Zones and drawers have names, but the map itself never shows them: search, Claude's tools and history use them.`,
  steps: [
    {
      title: "Draw a zone on the floor plan",
      body: `Press **+ Draw a zone**, then tap the zone's corners on the floor plan one by one. After three corners press **Finish** (or tap the first corner again). **Undo corner** takes back the last one, **Cancel** stops.

Drag to move around the plan and scroll to zoom. To reshape a zone, pick it and drag it or its corners.`,
      video: "settings-map/1",
      shot: "PC. Settings → Map: click + Draw a zone, click four corners on an empty part of the floor plan, click Finish; the new zone appears, picked. Drag one corner to reshape it.",
    },
    {
      title: "Name it and add its picture",
      body: `With the zone picked, type its name in the box on the right (for example *Electronics wall*).

Press **Add picture** and choose a photo of the zone taken **from where a person stands** in front of it; landscape works best. Then set **Looks** to the direction the photo faces on the floor plan.

A very wide photo is taken as a **360° panorama** (you look around in it); untick that box if it isn't one.`,
      video: "settings-map/2",
      shot: "PC. With the new zone picked: type “Electronics wall” in the name box, click Add picture, pick a photo; it shows; drag Looks to 90°.",
    },
    {
      title: "Pin its drawers, shelves and bins",
      body: `Pick **Drawer**, **Shelf** or **Bin** after *Tap the picture to add a*, then tap the picture where it is. A tag appears.

- Drag a tag to move it.
- Tap a tag, then drag its corners to fit the drawer's real size.
- A picked tag can switch kind, or **Delete** (its items stay in the zone).`,
      video: "settings-map/3",
      shot: "PC. On the zone's picture: pick Drawer, tap the top drawer; a tag appears; drag its corners to fit; pick Shelf and tap a shelf. Tap the first tag, then Delete.",
    },
    {
      title: "Doors between 360° zones",
      body: `On a 360° picture there's a fourth kind, **Zone**: a door. Pin it on the doorway and pick where it **Leads to**; on the map, tapping it walks into that zone. A door holds no items.`,
      video: "settings-map/4",
      shot: "PC. On a 360° zone: pick Zone, tap the doorway in the picture; in the picked tag's Leads to box pick “Machine room”.",
    },
    {
      title: "Zones that aren't on the map yet",
      body: `The row of zone buttons under the floor plan lists every zone. One marked **· not drawn** exists (items may be in it) but has no outline: pick it, then **+ Draw a zone** to give it one.

**Delete zone** removes a zone and its drawers, after asking.`,
      video: "settings-map/5",
      shot: "PC. Under the floor plan, click a zone button marked · not drawn, click + Draw a zone and draw its outline; it is no longer marked.",
    },
    {
      title: "System drawers",
      body: `At the bottom, **System drawers** has one row per system and one column per status from **Ready for QA** on. Pick the drawer where that system's made parts wait in that status.

A part in that status then shows a map button that flies straight to its drawer.`,
      video: "settings-map/6",
      shot: "PC. Scroll to System drawers; in Intake's Ready for QA cell pick a drawer; the cell shows its tag.",
    },
  ],
  tips: [
    "Take the zone photos in good light, straight on and from the same spot people stand at: that's how members recognise the drawer.",
    "Each item's place is set on the item itself (in Inventory), or for new items by its category's **Place for new items**.",
  ],
  troubleshoot: [
    {
      problem: "Finish stays grey",
      fix: "A zone needs at least three corners. Tap more corners on the plan.",
    },
    {
      problem: "There's no Zone kind to pin",
      fix: "Doors exist only on 360° pictures. Tick **360° panorama** if the picture is one.",
    },
    {
      problem: "“That's a door to another zone, not a place for items: pick a drawer, shelf or bin.”",
      fix: "Someone tried to put an item on a door. Pick a real drawer, shelf or bin for it.",
    },
  ],
  related: ["settings-lists", "settings-categories"],
});
