import type { ReactNode } from "react";
import type { Clash } from "@/lib/check/types";

// What the Commit windows' lists do when they stand beside Onshape's own model (src/app/onshape/panel/changes): the
// changes are shown there, so a row takes the camera to its part instead of opening small pictures.
export type OnModel = {
  open: string | null; // the change shown (its key)
  onOpen: (key: string | null) => void;
  view: ReactNode; // in the open row: what's shown, the old / new slider
  clash: (c: Clash) => void;
  pair: string | null; // the clash shown (pairKey)
  me: string; // whose name the commit goes in under
  head?: ReactNode; // beside "What changed": Show all, or what's still being read
  note?: ReactNode; // what couldn't be shown
  name: (name: string) => void; // parts of this name
  part: (key: string) => void; // a part, by its 3D model key
};
