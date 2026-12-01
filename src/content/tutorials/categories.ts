import type { Category } from "@/lib/tutorials/types";

// The Tutorials page's sections, in the order a new member meets them.
export const CATEGORIES: Category[] = [
  { id: "start", title: "Getting started", blurb: "Find your way around: the panels, search, modes, undo, the app on a phone.", icon: "home" },
  { id: "bom", title: "Robots, systems and the BOM", blurb: "The robot dashboard, a system's parts, statuses, the part window, bulk edits and versions.", icon: "list" },
  { id: "onshape", title: "Onshape", blurb: "Connect Onshape, link and sync systems from the Onshape panel, Basepart and Final, Insert.", icon: "link" },
  { id: "cad", title: "CAD page and 3D", blurb: "Move around the 3D robot, comment on parts, Design Reviews, versions, Design check, drawings.", icon: "gears" },
  { id: "fab", title: "Making parts (To Fab)", blurb: "Shop Fab, machines, batches and Auto Layout, 3D Printing, Factory Fab, counting parts made.", icon: "fab" },
  { id: "orders", title: "Ordering (COTS)", blurb: "Released parts, the Order list, how much to order, vendor carts, receiving and history.", icon: "cart" },
  { id: "inventory", title: "Inventory and the shop", blurb: "The shelf: categories, adding items, Scan, stock, conditions, places and the shop map.", icon: "box" },
  { id: "assembly", title: "Assembly", blurb: "Step-by-step build guides per sub-assembly: reading, writing and ticking steps.", icon: "screw" },
  { id: "team", title: "Team and admin", blurb: "Members and invites, your profile, Settings, Recently deleted, AI logs, the app from your own Claude.", icon: "users" },
];
