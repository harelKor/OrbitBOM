import type { Feature } from "@/lib/tutorials/types";

// The top bar search's "Pages & features": typing "laser", "order list" or "shop map" offers the
// page itself. {robot} = the robot the left panel points at. `cap` hides what the member's mode
// can't use.
export const FEATURES: Feature[] = [
  { title: "Home", href: "/", icon: "home", keywords: ["start", "main", "front page", "tiles"] },
  { title: "Robot dashboard", href: "/robots/{robot}", icon: "gauge", keywords: ["robot", "overview", "progress", "status breakdown", "systems", "3d status", "percent complete", "bom"] },
  { title: "Shop Fab", href: "/robots/{robot}/fab", icon: "fab", keywords: ["to fab", "fabrication", "manufacturing", "machines", "batches", "laser", "cnc", "router", "lathe", "mill", "bandsaw", "cut parts", "auto layout", "nesting", "gcode", "dxf"] },
  { title: "3D Printing", href: "/robots/{robot}/printing", icon: "printer", keywords: ["printers", "print", "prints", "bambu", "filament", "3d printed parts"] },
  { title: "Factory Fab", href: "/robots/{robot}/factory", icon: "factory", keywords: ["factory", "zivudim", "partner", "outsourced", "sent out", "external manufacturing"] },
  { title: "CAD page", href: "/robots/{robot}/cad-review", icon: "gears", keywords: ["cad", "cad review", "3d", "model", "viewer", "comments", "design review", "versions", "design check", "weight", "interference"] },
  { title: "Assembly guide", href: "/robots/{robot}/assembly", icon: "screw", keywords: ["assembly", "assemble", "build", "steps", "instructions", "sub-assembly", "how to build"] },
  { title: "To Review", href: "/robots/{robot}/review", icon: "review", keywords: ["review", "approve", "suggestions", "suggest setup", "ai review", "pending changes", "qa", "ready for qa"] },
  { title: "Robot inventory", href: "/robots/{robot}/inventory", icon: "box", keywords: ["robot inventory", "raw stock planner", "what the robot uses", "material needed", "shortfall"] },
  { title: "New project", href: "/robots/new", icon: "cube", cap: "manage", keywords: ["create robot", "add robot", "new project", "new season"] },
  { title: "CAD work", href: "/robots/{robot}/cad-work", icon: "note", keywords: ["cad work", "to do", "what to do", "set up", "drawings to make", "release", "waiting for qa", "changed parts"] },
  { title: "Machine stickers", href: "/robots/{robot}/fab/stickers", icon: "printer", keywords: ["qr", "qr code", "stickers", "label", "machine label", "print stickers"] },
  { title: "Orders", href: "/cots", icon: "cart", keywords: ["orders", "buy", "to buy", "on the way", "put away", "package arrived"] },
  { title: "Orders: Released", href: "/cots/released", icon: "cart", keywords: ["cots", "released", "to buy", "purchase", "orders", "buy parts"] },
  { title: "Orders: Order list", href: "/cots/order-list", icon: "cart", keywords: ["order list", "shopping list", "vendor carts", "copy list", "what to buy", "in route", "arrived"] },
  { title: "Order history", href: "/cots/history", icon: "history", keywords: ["order history", "past orders", "what we bought", "vendors"] },
  { title: "Inventory", href: "/inventory", icon: "box", keywords: ["inventory", "shelf", "stock", "storage", "items", "categories", "scan", "add item", "what we have"] },
  { title: "Inventory: short for the season", href: "/inventory?view=season", icon: "box", keywords: ["short", "missing", "season needs", "low stock", "restock"] },
  { title: "Inventory: used by robots", href: "/inventory?view=robots", icon: "box", keywords: ["short for robots", "robot needs", "used by robots"] },
  { title: "Members", href: "/members", icon: "users", keywords: ["team", "people", "invite", "approve", "join requests", "roles", "modes", "mentor"] },
  { title: "Profile", href: "/profile", icon: "user", keywords: ["my profile", "my name", "connect onshape", "onshape account", "mcp", "claude token", "my team"] },
  { title: "Settings", href: "/settings", icon: "gear", cap: "manage", keywords: ["settings", "categories", "locations", "places", "shop map", "conditions", "base materials", "backups", "recently deleted", "trash", "restore"] },
  { title: "AI logs", href: "/ai-logs", icon: "spark", keywords: ["ai", "claude", "mcp", "changes made by claude", "revert ai"] },
  { title: "Tutorials", href: "/tutorials", icon: "help", keywords: ["help", "guide", "how to", "learn", "manual", "docs"] },
];
