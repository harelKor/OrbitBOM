import type { V3 } from "@/lib/model/topology";
import type { Live, LiveComment } from "./live";
import type { BodyDetails } from "@/lib/drawing/brep";

// The words between our pages inside Onshape (the strip and the window, in frames) and the extension around them
// (extension/ui.js and onshape.js, which keep the same names in plain JavaScript). They talk over a private channel the
// extension hands over, never through Onshape's page. Adding a word: keep the old ones working, as members' extensions
// update later than the site. `bridge` in its hello says what a copy can do: 1 (2027-01-01) has no draw, call, picture,
// select, look, copies, region, keys, wide or close, and gives the window's pages no channel; 2 (the same day) has no pop,
// 3 no around.
export const BRIDGE = 4;

export type Place = { server: string; did: string; wvm: string; wvmid: string; eid: string; kind: "assembly" | "partstudio" | "other"; studios: string[] };
// Where a part in an assembly comes from: the version (or microversion) of its document that the assembly holds.
export type PartFrom = { did: string; wvm: string; wvmid: string; eid: string; partId: string; configuration: string };
// `key`: the picked part's identity (document:tab:part). `world` / `local`: the point pressed, mm, in the tab's
// frame and in the part's own. `view`: the camera, for the CAD page to show it from the same side. From bridge 2:
// `entity`: Onshape's id of the face, edge or corner in its part; `path`: the very copy in an assembly.
export type Picked = { kind: string; shape: string | null; key: string | null; name: string | null; world: V3 | null; local: V3 | null; view: unknown; entity?: string | null; path?: string[] | null; from?: PartFrom | null };

export type FromOnshape =
  | { type: "place"; place: Place | null; dark: boolean }
  | { type: "selection"; items: Picked[]; measure: string }
  | { type: "pin"; id: string }
  | { type: "again" } // somebody may have signed in or written in the other of our pages
  | { type: "shown" } // the window was opened again: draw again, closing it took everything off the model
  | { type: "key"; key: string }
  | { type: "pop"; data: PopOf | null } // to the comment's frame: what it shows
  | { type: "popped" } // to the strip: the comment beside its pin was closed
  | { type: "tap" } // to the comment's frame: the model was pressed
  | { type: "answer"; n: number; data?: unknown; error?: string };

// A comment beside its pin. `all`: the page with all of them. `turn`: the model turns to it (opened from a list, not by its pin).
export type PopOf = { c: LiveComment; live: Live; query: string; all: string; turn: boolean };
export type Mark = { key: string; color: string };
export type PinMark = { id: string; key: string | null; world: V3 | null; local: V3 | null; text: string; color: string; ink?: string };

// Shapes drawn over Onshape's model (onshape.js, "Drawing over the model"). Metres; `t`: 4x4, row-major, in the tab's
// frame. `behind`: how strong it stays where a `mask` item hides it (0 or left out: not at all). `lines`: edges only.
export type DrawShape = { id: string; positions: Float32Array; index: Uint32Array; edges?: Float32Array };
export type DrawItem = { shape: string; t: number[] } & ({ mask: true } | { mask?: false; color: string; alpha?: number; behind?: number; lines?: boolean });
// A part to pick: every copy of `key`, or the copy at `path`, or the face / edge / corner `entity` of it.
// `kind`: what the entity is, for `selection` to say it back.
export type Pick = { key?: string; path?: string[]; entity?: string; kind?: "face" | "edge" | "vertex" };
export type LookAt = { view?: unknown; at?: V3; half?: number }; // mm
export type Region = { x: number; y: number; w: number; h: number }; // parts of the 3D view's width and height
export type PictureOf = { dataUrl: string; w: number; h: number; view: unknown };
export type CopyAt = { key: string; name: string; path: string[]; from: PartFrom; t: number[] }; // metres, row-major, where it is now

export type ToOnshape =
  | { type: "ready"; bridge: number }
  | { type: "size"; w: number; h: number; full?: boolean } // the strip's; `full`: over nearly the whole screen, the window too
  | { type: "wide"; w: number } // the window's width
  | { type: "keys"; keys: string[] } // pressed with Alt: "KeyM", "Shift+KeyN"; the strip's only
  | { type: "marks"; marks: Mark[] }
  | { type: "pins"; pins: PinMark[] }
  | { type: "draw"; layer: string; eid: string; shapes: DrawShape[]; items: DrawItem[] } // new shapes, and all its items now
  | { type: "open"; path: string } // a panel page, in the window
  | { type: "close" } // the window
  | { type: "pop"; data: PopOf | null } // the strip: this comment beside its pin; its own frame: closed
  | { type: "again" } // tells the other of our pages something changed
  | { type: "ask"; n: number; what: keyof AnswerOf; [more: string]: unknown };

export type AskOf = {
  parts: undefined; // the open Part Studio's parts
  body: { partId: string }; // a part's faces and edges, in the open Part Studio
  call: { method: "GET" | "POST" | "DELETE"; path: string; data?: unknown }; // Onshape's API as the member; changes only in the open document (WRITES)
  picture: undefined; // the 3D view as it is now
  region: undefined; // a rectangle the member drags over it; null = cancelled
  select: { items: Pick[]; add?: boolean };
  look: { to: LookAt };
  copies: { fresh?: boolean }; // the open assembly's parts, where they are now
  around: Around; // other systems as real geometry round the open Part Studio
};
// `eid`: the assembly tab that holds them ("Systems around ..."). `own`: the Part Studio's part in it; `hold`: one of the
// systems' parts in it, which keeps them there. `strength`: 0 to 1, on this screen only; the rest is the document's.
export type Around = { do: "read" | "off" } | { do: "start"; eid: string; own: string; hold: { path: string[]; partId: string } } | { do: "on" | "update"; id: string } | { do: "remove"; eid: string } | { do: "strength"; value: number };
export type Context = { id: string; eid: string; tab: string; on: boolean };
export type AnswerOf = { parts: { partId: string; name: string }[]; body: BodyDetails; call: unknown; picture: PictureOf; region: Region | null; select: number; look: true; copies: CopyAt[]; around: Context[] | true };
