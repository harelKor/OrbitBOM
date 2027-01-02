import type { Mode } from "@/components/shell/mode";
import type { Tutorial } from "./types";

// Which tutorials are a member's own (Harel, 2027-01-02): the Tutorials home opens with the few their
// team uses most, and a topic lists theirs first, the other team's under them.

// The ones to read first, per mode, in this order. Someone with no team yet gets none: everything is
// read only for them, and "New here?" is what they need.
export const FOR_YOU: Record<Mode, readonly string[]> = {
  build: ["shop-fab-batches", "count-parts-made", "change-stock", "scan-item", "print-parts", "assembly-tick"],
  cad: ["sync-system", "update-cad", "system-bom", "part-drawings", "cad-comments", "design-check"],
  edit: ["new-robot", "manage-members", "bom-versions", "send-to-order", "design-reviews", "settings-lists"],
  none: [],
};

export function isForYou(t: Pick<Tutorial, "who">, mode: Mode) {
  if (mode === "edit" || mode === "none") return true;
  return t.who.includes("everyone") || t.who.includes(mode);
}

// A list in reading order, split into the member's own and the rest.
export function splitForYou<T extends Pick<Tutorial, "who">>(list: readonly T[], mode: Mode) {
  return { yours: list.filter((t) => isForYou(t, mode)), others: list.filter((t) => !isForYou(t, mode)) };
}
