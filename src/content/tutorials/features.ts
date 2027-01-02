import type { Feature } from "@/lib/tutorials/types";

// The top bar search's "Pages & features": typing "laser", "order list" or "shop map" offers the
// page itself. {robot} = the robot the left panel points at. `cap` hides what the member's mode
// can't use.
export const FEATURES: Feature[] = [
  { title: "Home", href: "/", icon: "home", keywords: ["start", "main", "front page", "tiles", "בית", "דף הבית"] },
  { title: "Robot dashboard", href: "/robots/{robot}", icon: "gauge", keywords: ["robot", "overview", "progress", "status breakdown", "systems", "3d status", "percent complete", "bom", "לוח הרובוט", "רובוט", "התקדמות", "מערכות", "אחוזים"] },
  { title: "Shop Fab", href: "/robots/{robot}/fab", icon: "fab", keywords: ["to fab", "fabrication", "manufacturing", "machines", "batches", "laser", "cnc", "router", "lathe", "mill", "bandsaw", "cut parts", "auto layout", "nesting", "gcode", "dxf", "ייצור", "ייצור בסדנה", "סדנה", "מכונות", "לייזר", "חיתוך", "כרסומת", "מחרטה", "מסור", "אצוות"] },
  { title: "Post Processing", href: "/robots/{robot}/fab?show=post", icon: "fab", keywords: ["post processing", "deburr", "tap", "sand", "paint", "עיבוד משלים", "עיבוד סופי", "גירוד"] },
  { title: "3D Printing", href: "/robots/{robot}/printing", icon: "printer", keywords: ["printers", "print", "prints", "bambu", "filament", "3d printed parts", "הדפסה", "הדפסות", "הדפסת תלת ממד", "מדפסת", "מדפסות", "פילמנט"] },
  { title: "Factory Fab", href: "/robots/{robot}/factory", icon: "factory", keywords: ["factory", "zivudim", "partner", "outsourced", "sent out", "external manufacturing", "מפעל", "ייצור במפעל", "זיוודים"] },
  { title: "CAD page", href: "/robots/{robot}/cad-review", icon: "gears", keywords: ["cad", "cad review", "3d", "model", "viewer", "comments", "design review", "versions", "design check", "weight", "interference", "תכן", "מודל", "תלת ממד", "תגובות", "גרסאות", "בדיקת תכן", "משקל"] },
  { title: "Assembly guide", href: "/robots/{robot}/assembly", icon: "screw", keywords: ["assembly", "assemble", "build", "steps", "instructions", "sub-assembly", "how to build", "הרכבה", "להרכיב", "שלבים", "הוראות הרכבה"] },
  { title: "Wiring", href: "/robots/{robot}/wiring", icon: "bolt", keywords: ["wiring", "wires", "cables", "electrical", "pdp", "can bus", "חיווט", "כבלים", "חוטים", "חשמל"] },
  { title: "Robot issues", href: "/robots/{robot}/issues", icon: "wrench", playing: true, keywords: ["issues", "broke", "broken", "repair", "lessons", "תקלות", "נשבר", "תיקון", "לקחים"] },
  { title: "Pit", href: "/pit", icon: "wrench", keywords: ["pit", "competition", "event", "packing", "pack list", "spares", "tools", "פיט", "תחרות", "אריזה", "ספיירים", "כלים"] },
  { title: "AI review", href: "/robots/{robot}/review", icon: "review", keywords: ["review", "approve", "suggestions", "suggest setup", "ai review", "to review", "pending changes", "בדיקה", "אישור", "לאשר", "הצעות"] },
  { title: "New project", href: "/robots/new", icon: "cube", cap: "manage", keywords: ["create robot", "add robot", "new project", "new season", "פרויקט חדש", "רובוט חדש"] },
  { title: "Orders: Released", href: "/cots/released", icon: "cart", keywords: ["cots", "released", "to buy", "purchase", "orders", "buy parts", "הזמנות", "רכש", "לקנות"] },
  { title: "Orders: Order list", href: "/cots/order-list", icon: "cart", keywords: ["order list", "shopping list", "vendor carts", "copy list", "what to buy", "in route", "arrived", "רשימת הזמנות", "רכש", "קניות", "מה להזמין"] },
  { title: "Order history", href: "/cots/history", icon: "history", keywords: ["order history", "past orders", "what we bought", "vendors", "היסטוריית הזמנות", "הזמנות קודמות"] },
  { title: "Inventory", href: "/inventory", icon: "box", keywords: ["inventory", "shelf", "stock", "storage", "items", "categories", "scan", "add item", "what we have", "מלאי", "מחסן", "מדף", "פריטים", "סריקה"] },
  { title: "Robot inventory", href: "/robots/{robot}/inventory", icon: "box", keywords: ["robot inventory", "raw stock planner", "what the robot uses", "material needed", "shortfall", "מלאי הרובוט", "חומר גלם"] },
  { title: "Inventory: short for the season", href: "/inventory?view=season", icon: "box", keywords: ["short", "missing", "season needs", "low stock", "restock", "חסר", "חוסרים"] },
  { title: "Inventory: used by robots", href: "/inventory?view=robots", icon: "box", keywords: ["short for robots", "robot needs", "used by robots", "חסר לרובוטים"] },
  { title: "Lent items", href: "/inventory/lending", icon: "users", keywords: ["lend", "lent", "lending", "borrow", "borrowed", "loan", "other teams", "השאלה", "השאלות", "להשאיל", "מושאלים"] },
  { title: "Members", href: "/members", icon: "users", keywords: ["team", "people", "invite", "approve", "join requests", "roles", "modes", "mentor", "חברי צוות", "חברים", "צוות", "הזמנת חברים"] },
  { title: "Profile", href: "/profile", icon: "user", keywords: ["my profile", "my name", "connect onshape", "onshape account", "mcp", "claude token", "my team", "notifications", "push", "alerts", "פרופיל", "השם שלי", "התראות"] },
  { title: "Settings", href: "/settings", icon: "gear", cap: "manage", keywords: ["settings", "categories", "locations", "places", "shop map", "conditions", "base materials", "backups", "recently deleted", "trash", "restore", "הגדרות", "מיקומים", "גיבויים", "נמחקו לאחרונה"] },
  { title: "AI logs", href: "/ai-logs", icon: "spark", keywords: ["ai", "claude", "mcp", "changes made by claude", "revert ai", "יומני AI", "שינויים של קלוד"] },
  { title: "Tutorials", href: "/tutorials", icon: "help", keywords: ["help", "guide", "how to", "learn", "manual", "docs", "מדריכים", "מדריך", "עזרה"] },
];
