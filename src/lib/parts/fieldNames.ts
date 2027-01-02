// Pure: Recent actions (lib/data/actions.ts) and a part's life story (story.ts) name its fields with it.

// What each changed field is called on an action box. Status is stored as the fields it sets.
const FIELD_NAMES: Record<string, string> = {
  designState: "Status",
  donePreprocess: "Status",
  doneProcess1: "Status",
  doneProcess2: "Status",
  qaHeld: "Status",
  cotsQa: "Status",
  postDone: "Post processed",
  keptIn: "Kept in",
  material: "Material",
  preProcess: "Processes",
  process1: "Processes",
  process2: "Processes",
  extraProcesses: "Processes",
  addedProcesses: "Processes",
  classification: "Type",
  displayName: "Name",
  partNumber: "Part number",
  quantity: "Quantity",
  note: "Note",
  notePhoto: "Note",
  fabricators: "Fabricators",
  drawingUrl: "Drawing",
  inventoryItemId: "Inventory",
  priority: "Priority",
  deadline: "Deadline",
  designerName: "Designer",
  description: "Description",
  estMinutes: "Time",
  actualMinutes: "Time",
  created: "Added",
  dismissedAt: "Dismissed",
  removedFromCadAt: "Dismissed", // set with it (lib/parts/dismiss.ts)
  copiedSetup: "Copied setup", // from the twin system's parts (lib/parts/twinSetup.ts)
};
export const fieldName = (f: string) => FIELD_NAMES[f] ?? f.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
