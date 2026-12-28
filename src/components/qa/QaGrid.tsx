import type { CardPart } from "@/components/bom/types";
import { isBoughtQa } from "@/lib/status";

// The part after this one among those still waiting, from the top again at the end.
export function nextToCheck(waiting: CardPart[], id: string): CardPart | null {
  const at = waiting.findIndex((p) => p.id === id);
  return [...waiting.slice(at + 1), ...waiting.slice(0, Math.max(at, 0))][0] ?? null;
}

// The parts to QA, split into COTS (just bought) and Shop (just made) only when both have parts;
// otherwise one grid as before (Harel, 2026-11-20).
export function QaGrid({ parts, card }: { parts: CardPart[]; card: (p: CardPart) => React.ReactNode }) {
  const bought = parts.filter(isBoughtQa);
  const made = parts.filter((p) => !isBoughtQa(p));
  if (!bought.length || !made.length) return <div className="card-grid">{parts.map(card)}</div>;
  return (
    <div className="space-y-4">
      {[
        ["COTS", bought],
        ["Shop", made],
      ].map(([title, list]) => (
        <section key={title as string} className="space-y-2">
          <h3 className="text-sm font-bold tracking-wide text-subtle uppercase">
            {title as string} <span className="font-mono tabular-nums">{(list as CardPart[]).length}</span>
          </h3>
          <div className="card-grid">{(list as CardPart[]).map(card)}</div>
        </section>
      ))}
    </div>
  );
}
