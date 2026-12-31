import { FastLink } from "@/components/ui/FastLink";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { leftCounts, managing, nextStep, STEPS, whatsLeft, type Manage, type Step } from "@/components/bom/whatsLeft";
import type { CardPart } from "@/components/bom/types";

const STEP_TEXT: Record<Step, string> = { setup: "to set up", name: "to name", draw: "to draw", release: "to release" };
const MANAGE_TEXT: Record<Manage, string> = { shop: "in the shop", qa: "waiting for QA", late: "late" };

// A row per system for the CAD Team (Harel, 2026-12-31). While the robot is designed: what each system
// still waits for, the same four counts as its page's What's left. Once it's in the shop: what is being
// made, what waits for their QA, and late orders. A number opens the system there. The member's own
// system is first; one with nothing left isn't a row.
export function SystemsLeft({ robotId, systems, parts, cad, prototype, own, today }: { robotId: string; systems: { id: string; name: string }[]; parts: CardPart[]; cad: boolean; prototype: boolean; own: string | null; today: string }) {
  const bySystem = Map.groupBy(parts, (p) => p.systemId);
  const rows = systems
    .map((s) => {
      const list = bySystem.get(s.id) ?? [];
      const cells: { key: string; n: number; text: string; tone: string }[] = [];
      if (cad) {
        const counts = leftCounts(whatsLeft(list, { systemName: s.name, prototype }));
        const next = nextStep(counts);
        for (const k of STEPS) if (counts[k]) cells.push({ key: k, n: counts[k], text: STEP_TEXT[k], tone: k === next ? "text-accent" : "text-fg" });
      } else {
        const m = managing(list, today);
        for (const k of ["shop", "qa", "late"] as const) if (m[k].length) cells.push({ key: k, n: m[k].length, text: MANAGE_TEXT[k], tone: k === "late" ? "text-bad" : k === "qa" ? "text-warn" : "text-fg" });
      }
      return { ...s, cells, parts: list.length };
    })
    .sort((a, b) => Number(b.id === own) - Number(a.id === own));
  const open = rows.filter((r) => r.cells.length);
  // Systems with parts and nothing left. (One with no BOM yet isn't finished, so it isn't counted.)
  const finished = rows.filter((r) => !r.cells.length && r.parts).length;
  if (!open.length) return null;
  return (
    <section aria-label={cad ? "What's left" : "Systems"} className="panel divide-y divide-line overflow-hidden">
      {open.map((r) => (
        <div key={r.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 ${r.id === own ? "bg-accent/5" : ""}`}>
          <FastLink href={`/robots/${robotId}/systems/${r.id}`} className="press min-w-0 basis-40 truncate py-1 font-medium text-fg-2 hover:text-accent max-sm:basis-full pointer-coarse:min-h-9" >
            <span translate="no" dir="auto">{r.name}</span>
          </FastLink>
          {r.cells.map((c) => (
            <FastLink key={c.key} href={`/robots/${robotId}/systems/${r.id}?show=${c.key}`} className="press inline-flex items-baseline gap-1 rounded-md px-1.5 py-1 text-sm text-muted hover:bg-raised hover:text-fg active:scale-[0.98] pointer-coarse:min-h-9 pointer-coarse:items-center">
              <span className={`font-mono font-semibold tabular-nums ${c.tone}`}>{c.n}</span>
              <span>{c.text}</span>
            </FastLink>
          ))}
        </div>
      ))}
      {cad && finished > 0 && (
        <p className="flex items-center gap-1.5 px-4 py-2 text-sm text-subtle">
          <CheckIcon className="h-3.5 w-3.5 text-ok" />
          <span>{finished === 1 ? "1 system has nothing left" : `${finished} systems have nothing left`}</span>
        </p>
      )}
    </section>
  );
}
