import { ShortWhenCut } from "./ShortWhenCut";
import { getCotsStatus } from "@/config/cots";
import { getStatus, statusText } from "@/config/statuses";
import { textOn } from "@/components/bom/options";
import { IN_ROBOT, IN_ROBOT_COLOR } from "@/lib/assembly/inRobot";

// Names too long for a narrow card: short when they would be cut off (Harel, 2026-12-27).
const SHORT: Record<string, string> = { "Secondary Production": "S-P", "Post Processing": "P-P" };

// A part status in its config colour. `label` is the name to show when the part's machine has its
// own name for the status (statusLabel in src/config/statuses.ts).
export function StatusPill({ status, label, size = "sm" }: { status: string; label?: string; size?: "sm" | "md" | "lg" }) {
  const color = status === IN_ROBOT ? IN_ROBOT_COLOR : (getStatus(status)?.color ?? getCotsStatus(status)?.color ?? "#cbd5e1");
  const name = label ?? statusText(status);
  return (
    <span
      className={`relative inline-flex max-w-full items-center rounded-full font-semibold whitespace-nowrap ${size === "lg" ? "px-3.5 py-1.5 text-sm" : size === "md" ? "px-3 py-1 text-xs" : "px-2 py-0.5 text-[0.6875rem]"}`}
      style={{ background: color, color: textOn(color) }}
    >
      {size !== "sm" && <span className={`mr-1.5 shrink-0 rounded-full bg-current opacity-70 ${size === "lg" ? "h-2 w-2" : "h-1.5 w-1.5"}`} />}
      {SHORT[name] ? <ShortWhenCut text={name} short={SHORT[name]} /> : <span className="truncate">{name}</span>}
    </span>
  );
}
