// The API a recording script uses (scripts/tutorials/record/<slug>.ts). A script default-exports
// its clips; `npm run tutorials:record -- <slug>` records them into scripts/tutorials/out/<slug>/.
//
//   import { clips } from "../api";
//   export default clips([
//     { id: "inventory-stock/1", viewport: "phone", start: "/inventory", run: async (t) => {
//         await t.click('text=Gears', "Open a category");
//         await t.zoom("[data-item]", { scale: 1.6 });
//         await t.wait(800);
//     } },
//   ]);
import type { Locator, Page } from "playwright-core";
import { demoId, DEMO_ROBOT_ID } from "./local";

// A CSS / Playwright selector ("text=Move", "role=button[name='Save']", "[data-item] >> nth=0"),
// or a Locator built from `t.page` (t.page.getByRole("button", { name: "Save" })).
export type Target = string | Locator;
// A spot on the screen in CSS px (the 3D view, an empty area), for gestures that aren't on an element.
export type Point = { x: number; y: number };

export type Viewport = "pc" | "phone";
// pc: a 1280×800 window. phone: a 390×844 touch screen. The video is the same size.
export type ClipMode = "edit" | "cad" | "build";
// Who the signed-in account is for the clip (the recorder sets the local dev account's member row
// before the clip and puts it back to admin after the run). admin: an admin (`mode` picks Edit |
// CAD | Build); cad / build: a CAD / Build Team member (no mode switch in the top bar); mentor: a
// CAD Team mentor (approves To check comments); none: an approved member with no team (read-only).
// Its name shows as "Demo Admin", "Demo CAD", "Demo Build", "Demo Mentor" or "Demo Member".
export type ClipAs = "admin" | "cad" | "build" | "mentor" | "none";

export type Clip = {
  // "<slug>/<n>": the tutorial's slug and the step number, as the tutorial's `video` names it.
  // Saved as out/<slug>/<n>.mp4 and .jpg, uploaded to R2 as tutorials/<slug>/<n>.mp4 | .jpg.
  id: string;
  viewport: Viewport;
  // The step's `shot` note from the tutorial (src/content/tutorials/…), copied here so the script
  // can be checked against it. Not used by the recorder. A note's "PC." / "Phone." is `viewport`,
  // where it starts is `start`, and each click / hover / typing is one call on `t`.
  shot?: string;
  // The page the clip opens on (the recording starts once it has loaded, so no blank start).
  // Default "/". `t.ids` has the demo seed's ids for robot / system / item paths.
  start?: string;
  // The signed-in dev admin's mode for this clip (the Edit | CAD | Build pick). Default "edit".
  mode?: ClipMode;
  // Who is signed in (see ClipAs). Default "admin".
  as?: ClipAs;
  // Pages to load once before recording, so `npm run dev` has compiled them (each first visit of a
  // page compiles it for seconds). `start` is always warmed.
  warm?: string[];
  // Where captions sit. Default "bottom"; use "top" when the step works at the bottom of the screen.
  captionAt?: "top" | "bottom";
  // Seconds into the clip for the poster (JPG). Default: the first frame.
  poster?: number;
  // Runs on the loaded start page before the recording begins, to set up what the shot starts from
  // (a side panel folded, a change already made and undone, a phone's user agent). Not in the video.
  prepare?: (t: { page: Page; ids: DemoIds }) => Promise<void>;
  // Re-run the demo seed before this clip (it changes data the next clip should see fresh). The
  // recorder always seeds once before a run unless --no-seed.
  reseed?: boolean;
  run: (t: Tape) => Promise<void>;
};

export type ZoomOptions = {
  // How much to zoom in (1 = none). Default: fit the target with some room. At most 1.6 (a zoom
  // enlarges the recorded pixels; past that text gets soft).
  scale?: number;
  // Length of the zoom move, ms. Default 700.
  ms?: number;
};

export type Tape = {
  // The real Playwright page, for anything the helpers don't cover (read text, wait for a request).
  page: Page;
  viewport: Viewport;
  // Ids the demo seed made (scripts/tutorials/seed.ts), for paths: `/robots/${t.ids.robot}/fab`.
  ids: DemoIds;
  // Load a page. The wait for it (dev compiles, data) is cut out of the video.
  goto(path: string): Promise<void>;
  // Glide the cursor (finger on a phone) to the target and click (tap) it. With a caption, it
  // shows from now until the next caption.
  click(target: Target | Point, caption?: string): Promise<void>;
  // Glide to the target, click it, and type at a human pace (select-all first with `replace`).
  type(target: Target, text: string, caption?: string, opts?: { replace?: boolean }): Promise<void>;
  // A key or chord: "Enter", "Escape", "Control+K".
  press(key: string, caption?: string): Promise<void>;
  // PC: glide the mouse over the target and rest there (tooltips, hover states).
  hover(target: Target | Point, caption?: string): Promise<void>;
  // Right-click (PC context menus, the 3D view's menu).
  rightClick(target: Target | Point, caption?: string): Promise<void>;
  // Double-click (PC) / double-tap (phone).
  doubleClick(target: Target | Point, caption?: string): Promise<void>;
  // Press, move to `to` (an element, a point, or an offset from the start) and release: sliders,
  // Kanban cards, box select, turning the 3D view (button "right" turns it, "middle" moves it in
  // Onshape's controls). On a phone it is one finger. `hold`: ms to stay still after pressing
  // (long-press-then-drag). `ms`: how long the move takes.
  drag(from: Target | Point, to: Target | Point | { dx: number; dy?: number }, opts?: { button?: "left" | "right" | "middle"; ms?: number; hold?: number; caption?: string }): Promise<void>;
  // Turn the mouse wheel over the target (negative = up / zoom in on the 3D view).
  wheel(target: Target | Point, deltaY: number, opts?: { stepMs?: number; caption?: string }): Promise<void>;
  // Scroll the page (or a scrolling element) smoothly by deltaY px.
  scrollBy(deltaY: number, target?: Target): Promise<void>;
  // Touch and hold (phone) / hold the mouse button (PC).
  longPress(target: Target | Point, opts?: { ms?: number; caption?: string }): Promise<void>;
  // A quick one-finger swipe (phone) / mouse flick (PC) from the target by dx / dy.
  swipe(target: Target | Point, by: { dx?: number; dy?: number }, opts?: { ms?: number; caption?: string }): Promise<void>;
  // Two fingers moving apart (scale > 1) or together (< 1) around the target (phone).
  pinch(target: Target | Point, scale: number, opts?: { ms?: number; caption?: string }): Promise<void>;
  // Pick an option of a <select> (glides to it first).
  select(target: Target, value: string, caption?: string): Promise<void>;
  // Scroll the target smoothly to the middle of the screen.
  scrollTo(target: Target): Promise<void>;
  // The caption strip: text until the next caption, or null to hide it.
  caption(text: string | null): Promise<void>;
  // Zoom the video in on an area (smoothly); stays until unzoom() or the clip ends.
  zoom(target: Target | Point, opts?: ZoomOptions): Promise<void>;
  unzoom(opts?: { ms?: number }): Promise<void>;
  // Hold the frame (let the viewer read).
  wait(ms: number): Promise<void>;
  // Wait for the target to be visible; the wait is cut out of the video when it takes long.
  waitFor(target: Target, opts?: { timeout?: number }): Promise<void>;
  // Run something whose duration shouldn't show (a slow save): it is cut from the video.
  offCamera<T>(fn: () => Promise<T>): Promise<T>;
};

export type DemoIds = {
  robot: string;
  system(key: "drivetrain" | "intake" | "shooter" | "climber" | "elevator"): string;
  item(key: string): string; // seed.ts ITEMS keys: "kraken", "al3", "gear14"…
  place(key: string): string; // zone / spot keys: "hardware", "drawer-gears"…
  member(key: string): string; // "yael", "omer"…
};

export const DEMO_IDS: DemoIds = {
  robot: DEMO_ROBOT_ID,
  system: (key) => demoId(`system:${key}`),
  item: (key) => demoId(`item:${key}`),
  place: (key) => demoId(`place:${key}`),
  member: (key) => demoId(`member:${key}`),
};

// Typed helper for a recording script's default export.
export const clips = (list: Clip[]) => list;
