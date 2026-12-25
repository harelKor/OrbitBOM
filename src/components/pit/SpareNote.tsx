import type { SpareState } from "@/lib/pit/spares";

// Under a BOM spare's name: how many are ready, what's still being made, and whether the spare is the
// same version as the robot's part.
const TONE = {
  good: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300",
  bad: "bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300",
  look: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200",
} as const;

export function matchText(s: SpareState): { tone: keyof typeof TONE; text: string } | null {
  if (s.match === "none") return { tone: "look", text: "No spare made yet" };
  if (s.match === "same") return { tone: "good", text: "Same version as the robot" };
  if (s.match === "unknown") return { tone: "look", text: s.why === "material" ? "Check by hand: other material" : "Check by hand: version unknown" };
  if (s.match === "different") return { tone: "bad", text: s.spare && s.robot && s.spare !== s.robot ? `Different version: spare ${s.spare}, robot ${s.robot}` : "Different version from the robot" };
  return null;
}

export function SpareNote({ spare }: { spare: SpareState }) {
  const match = matchText(spare);
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <span className={`tabular-nums ${spare.ready >= spare.need ? "text-muted" : "font-semibold text-amber-800 dark:text-amber-300"}`}>{`${spare.ready} of ${spare.need} ready`}</span>
      {spare.coming.map((c) => (
        <span key={c.status} className="text-muted tabular-nums">
          {c.count} {c.status}
        </span>
      ))}
      {match && <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ${TONE[match.tone]}`}>{match.text}</span>}
      {spare.remaking && <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ${TONE.look}`}>The robot&apos;s part is being remade</span>}
    </span>
  );
}
