import type { ModelKind } from "@/db/schema";
import type { IconName } from "@/components/ui/Icon";

// What OrbitParts can do on the open tab, in one list (Harel, 2027-01-02): the strip's Tools and the window's first page
// both show it, with the same words in the same order.
export type Entry = { key: string; label: string; sub: string; icon: IconName; page?: string };
type Tab = { full: boolean; system: boolean; model: ModelKind | null; robot: boolean };

// `full`: this copy of the extension can draw and change the document. `model`: what the tab is linked as, null for none.
// The groups, one after the other: what comes in and goes out, what's made here, what's looked at.
export function pagesOf({ full, system, model, robot }: Tab): { moves: Entry[]; makes: Entry[]; looks: Entry[] } {
  const wholeRobot = model === "final" && !system;
  return {
    moves: [
      ...(full && wholeRobot ? [{ key: "robot", page: "robot", label: "Systems", sub: "Insert and update them in the robot", icon: "layers" as const }] : []),
      ...(full && model && !wholeRobot ? [{ key: "changes", page: "changes", label: model === "basepart" ? "Update Basepart" : "Update BOM or CAD", sub: "Send this tab to OrbitParts", icon: "share" as const }] : []),
      ...(full && !wholeRobot ? [{ key: "links", page: "links", label: "Derives", sub: "From the Basepart and other systems", icon: "link" as const }] : []),
    ],
    makes: [
      { key: "insert", page: "insert", label: "Insert parts", sub: "From a robot or the shelf", icon: "download" },
      ...(full && model === "final" && system ? [{ key: "names", page: "names", label: "Names", sub: "Number the parts on the model", icon: "pencil" as const }] : []),
    ],
    looks: [...(model || robot ? [{ key: "comments", page: "comments", label: "Comments", sub: "All of them, one after the other", icon: "note" as const }] : [])],
  };
}
