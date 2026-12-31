// Fired on window when the robot's 3D model no longer matches the BOM (a commit); an open
// RobotViewer rebuilds it from Onshape.
export const MODEL_STALE_EVENT = "orbit:model-stale";

// The event's detail: a listener sets `taken` and calls `resolve` once the model is rebuilt.
export type ModelStaleDetail = { resolve: () => void; taken: boolean };

// Fired on window by a double-click on a part in a 3D view: the card for that BOM part (on this
// page) opens its details window and sets `taken`. When no card took it, the viewer goes to the
// part's system page and leaves the id under OPEN_PART_PENDING, which the card opens on arrival.
export const OPEN_PART_EVENT = "orbit:open-part";
export type OpenPartDetail = { partId: string; taken: boolean };
export const OPEN_PART_PENDING = "orbit:open-part";

// Bulk edit and the 3D view on a system page (Harel, 2026-11-10): BomView fires BULK_SELECTION_EVENT
// with the selected part ids whenever they change (null when Bulk edit ends), and the viewer draws
// them in green; while it's on, a click on a part in the viewer fires BULK_TOGGLE_EVENT with its
// id, which adds it to or takes it out of the selection. A viewer that mounts later asks with
// BULK_ASK_EVENT, and BomView fires the selection again. `focus`: the Naming panel's pressed part
// or section (Harel, 2026-12-20), drawn orange over the green.
export const BULK_SELECTION_EVENT = "orbit:bulk-selection";
export type BulkSelectionDetail = { ids: string[] | null; focus?: string[] | null };
export const BULK_TOGGLE_EVENT = "orbit:bulk-toggle";
// `set`: a box select's part, added (true) or taken off with Ctrl (false) rather than toggled.
// `ctrl`: the tap had Ctrl (or ⌘) held. `partId` null: a tap on empty space (the Naming window drops
// its picks; Harel, 2026-12-22).
export type BulkToggleDetail = { partId: string | null; set?: boolean; ctrl?: boolean };
export const BULK_ASK_EVENT = "orbit:bulk-ask";

// Naming panel → Suggest (plan/part-naming.md): BomView asks the page's 3D view for how its parts
// sit together (shared faces, screws, rigid bodies; lib/naming/read.ts). A viewer with the model
// loaded sets `taken` and later calls `resolve` (null when it couldn't read them).
export const NAMING_GRAPH_EVENT = "orbit:naming-graph";
export type NamingGraphDetail = {
  partIds: string[];
  taken: boolean;
  resolve: (graph: import("@/lib/naming/suggest").NamingInput | null) => void;
  progress?: (text: string) => void;
};

// Naming panel → Isolate (Harel, 2026-12-21): shows only these BOM parts in the page's 3D view, as
// the view's own Isolate does. A viewer with the model loaded sets `taken`.
export const ISOLATE_PARTS_EVENT = "orbit:isolate-parts";
export type IsolatePartsDetail = { partIds: string[]; taken: boolean };

// Naming window ↔ the page's 3D view (Harel, 2026-12-21: "a 3D view so I can check against it"):
// while the window is open (on a phone, on its 3D tab), the page's own 3D view (same model, nothing
// loaded twice) moves over the window's 3D pane, `rect` in window px, colours each part by its section
// (`colors`, part id → colour; parts not in the panel fade); picked cards come as the bulk focus,
// lit orange. null: back in the page. The latest one is kept for a viewer that mounts later.
export const NAMING_DOCK_EVENT = "orbit:naming-dock";
// `plain`: the Set up window's (Harel, 2026-12-31): every part grey, only the pressed row's lit.
export type NamingDockDetail = { rect: { left: number; top: number; width: number; height: number }; colors: Record<string, string>; plain?: boolean } | null;
let dock: NamingDockDetail = null;
export function setNamingDock(next: NamingDockDetail) {
  dock = next;
  window.dispatchEvent(new CustomEvent<NamingDockDetail>(NAMING_DOCK_EVENT, { detail: next }));
}
export const namingDock = () => dock;

// The Naming window's lines in the docked 3D view's right-click menu (Harel, 2026-12-22: "add the
// right click menu to parts that aren't selected in the naming yet"): Move to, Remove, for the BOM
// parts the menu is on. Set while the window is open.
export type NamingMenu = (partIds: string[]) => import("@/components/ui/PopupMenu").MenuItem[];
let namingMenuFn: NamingMenu | null = null;
export const setNamingMenu = (fn: NamingMenu | null) => void (namingMenuFn = fn);
export const namingMenu = () => namingMenuFn;
