// "Open system 3D" / "Open robot 3D" from the BOM's right-click menu (Harel, 2026-12-21): asks the
// page's 3D view (RobotViewer) to open large. The viewer that answers cancels the event, so the menu
// knows whether one did; with none on the page it goes to a page that has one.
export const OPEN_3D_EVENT = "orbit:open-3d";
export type Open3dDetail = { scope: "system" | "robot" };

// True when a 3D view on this page took it.
export function askOpen3d(scope: Open3dDetail["scope"]): boolean {
  return !window.dispatchEvent(new CustomEvent<Open3dDetail>(OPEN_3D_EVENT, { detail: { scope }, cancelable: true }));
}

// A page opened with this hash opens its 3D view large.
export const OPEN_3D_HASH = "#3d";
