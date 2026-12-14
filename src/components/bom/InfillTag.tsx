import { partInfill, type Infill } from "@/config/printMaterials";

// The small "High" / "Low" beside a printed part's material: which infill to print it at, from its
// Onshape material ("PLA High", config/printMaterials.ts). The part's material stays the plain
// "PLA" (Harel, 2026-12-14). Nothing for other materials.
const TONE: Record<Infill, string> = {
  High: "border-orange-500/50 bg-orange-400/15 text-orange-700 dark:text-orange-300",
  Low: "border-sky-500/50 bg-sky-400/15 text-sky-700 dark:text-sky-300",
};

export function InfillTag({ onshapeMaterial, material, className = "" }: { onshapeMaterial: string | null | undefined; material?: string | null; className?: string }) {
  const infill = partInfill(onshapeMaterial, material);
  if (!infill) return null;
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-px text-[0.625rem] leading-tight font-bold whitespace-nowrap ${TONE[infill]} ${className}`}
      title={`Print at ${infill.toLowerCase()} infill (Onshape material "${onshapeMaterial}")`}
    >
      {infill}
    </span>
  );
}
