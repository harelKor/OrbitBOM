// The pages Shift + a letter opens, for Shortcuts and for the list in the "?" window.
export const PAGE_KEYS: { key: string; label: string; href: string; robot?: true /* after the robot's own address */ }[] = [
  { key: "H", label: "Home", href: "/" },
  { key: "D", label: "Robot Dashboard", href: "", robot: true },
  { key: "F", label: "Shop Fab", href: "/fab", robot: true },
  { key: "A", label: "Assembly", href: "/assembly", robot: true },
  { key: "M", label: "CAD", href: "/cad-review", robot: true },
  { key: "R", label: "AI review", href: "/review", robot: true },
  { key: "C", label: "Orders", href: "/cots" },
  { key: "V", label: "Inventory", href: "/inventory" },
];
// I has opened Inventory too since before the list.
export const pageOfKey = (key: string) => PAGE_KEYS.find((p) => p.key === (key.toUpperCase() === "I" ? "V" : key.toUpperCase()));
