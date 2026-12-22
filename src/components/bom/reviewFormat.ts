import { machineName } from "@/config/machines";

// A suggestion's field values as people read them: machine names, COTS / In-House, item names.
// Shared by the part window's "old → new" rows and the Approve deck's cards.
export function formatReviewValue(field: string, value: unknown, itemNames: Record<string, string>): string {
  if (value === null || value === undefined || value === "") return field === "inventoryItemId" ? "Unlinked" : "None";
  if (field === "classification") return value === "cots" ? "COTS" : value === "undefined" ? "Undefined" : "In-House";
  if (field === "preProcess" || field === "process1" || field === "process2") return machineName(String(value));
  if (field === "addedProcesses" && Array.isArray(value)) return value.map((p: { machine?: string }) => machineName(String(p.machine))).join(" → ") || "None";
  if (field === "inventoryItemId") return itemNames[String(value)] ?? "Inventory item";
  if (Array.isArray(value)) return value.length ? `${value.length} ${value.length === 1 ? "link" : "links"}` : "None";
  if (typeof value === "object") return "—";
  return String(value);
}

const LABELS: Record<string, string> = {
  classification: "Type",
  material: "Material",
  preProcess: "Pre-process",
  process1: "Process 1",
  process2: "Process 2",
  addedProcesses: "Processes",
  inventoryItemId: "Inventory item",
  cotsLinks: "Where to buy",
  unitPrice: "Price",
  quantity: "Quantity",
};
export const reviewFieldLabel = (field: string) => LABELS[field] ?? field.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
