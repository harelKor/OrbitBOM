import type { V3 } from "@/lib/model/topology";
import type { BodyDetails } from "@/lib/drawing/brep";

// The words between the strip (our page, in a frame) and the extension around it (extension/ui.js, which keeps the
// same names in plain JavaScript). They talk over a private channel the extension hands over, never through
// Onshape's page. Adding a word: keep the old ones working, as members' extensions update later than the site.
export const BRIDGE = 1;

export type Place = { server: string; did: string; wvm: string; wvmid: string; eid: string; kind: "assembly" | "partstudio" | "other"; studios: string[] };
// `key`: the picked part's identity (document:tab:part). `world` / `local`: the point pressed, mm, in the tab's
// frame and in the part's own. `view`: the camera, for the CAD page to show it from the same side.
export type Picked = { kind: string; shape: string | null; key: string | null; name: string | null; world: V3 | null; local: V3 | null; view: unknown };

export type FromOnshape =
  | { type: "place"; place: Place | null; dark: boolean }
  | { type: "selection"; items: Picked[]; measure: string }
  | { type: "pin"; id: string }
  | { type: "again" } // somebody may have signed in or written in the window
  | { type: "answer"; n: number; data?: unknown; error?: string };

export type Mark = { key: string; color: string };
export type PinMark = { id: string; key: string | null; world: V3 | null; local: V3 | null; text: string; color: string };
export type ToOnshape =
  | { type: "ready"; bridge: number }
  | { type: "size"; w: number; h: number }
  | { type: "marks"; marks: Mark[] }
  | { type: "pins"; pins: PinMark[] }
  | { type: "open"; path: string } // a panel page, in the window
  | { type: "ask"; n: number; what: "parts" } // the tab's parts: { partId, name }[]
  | { type: "ask"; n: number; what: "body"; partId: string };

export type AnswerOf = { parts: { partId: string; name: string }[]; body: BodyDetails };
