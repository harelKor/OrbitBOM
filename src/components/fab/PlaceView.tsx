"use client";

import { memo } from "react";
import { usePartDetails } from "@/components/bom/PartDetailsHost";
import { isCardBodyClick, ThumbStatus } from "@/components/bom/PartCard";
import { statusTint } from "@/components/ui/statusTint";
import { StatusField, type SaveFn } from "@/components/bom/fields";
import { partIds, partTitle, type CardPart } from "@/components/bom/types";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { useCan } from "@/components/shell/ModeContext";
import { useNothingText } from "@/components/shell/SearchStrip";
import { KEPT_IN, KEPT_IN_COLOR, homeOf, keptInLabel, organiseState, type KeptIn } from "@/lib/parts/keptIn";
import type { PartChanges } from "@/lib/parts/changes";
import { computeStatus } from "@/lib/status";
import { askConfirm } from "@/components/ui/useConfirm";
import { FabSection } from "./WorkView";

// To organise (Harel, 2026-12-26): every machined or post-processed part that isn't where it belongs
// yet, with a box saying where it is. One put in its place stays in its spot until the member leaves
// (`placed`), so a wrong tap can be changed; the ones already put away fold below.
export function OrganiseView({ parts, placed, saveFor, save }: { parts: CardPart[]; placed: ReadonlySet<string>; saveFor: (id: string) => SaveFn; save: (ids: string[], changes: PartChanges) => void }) {
  const nothing = useNothingText();
  const todo: CardPart[] = [];
  const away: CardPart[] = [];
  for (const p of parts) {
    const state = organiseState(p);
    if (state) (state === "todo" || placed.has(p.id) ? todo : away).push(p);
  }
  const bySystem = (a: CardPart, b: CardPart) => a.systemName.localeCompare(b.systemName, undefined, { numeric: true });
  // A whole box or drawer at once (Harel, 2027-01-01): several parts carried to one place together.
  const work = useCan("work");
  const trips = new Map<string, { home: KeptIn; system: string; parts: CardPart[] }>();
  for (const p of todo) {
    const home = homeOf(p);
    if (!home || organiseState(p) !== "todo") continue;
    const key = keptInLabel(home, p.systemName);
    const trip = trips.get(key) ?? { home, system: p.systemName, parts: [] };
    trip.parts.push(p);
    trips.set(key, trip);
  }
  const many = [...trips].filter(([, t]) => t.parts.length > 1).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  const putAll = async (label: string, t: { home: KeptIn; parts: CardPart[] }) => {
    const yes = await askConfirm({
      title: `All ${t.parts.length} in ${label}?`,
      body: (
        <ul translate="no" className="space-y-0.5">
          {t.parts.map((p) => (
            <li key={p.id} dir="auto" className="truncate">{partTitle(p)}</li>
          ))}
        </ul>
      ),
      confirm: "They're in",
    });
    if (yes) save(t.parts.map((p) => p.id), { keptIn: t.home });
  };
  const cards = (list: CardPart[]) => list.sort(bySystem).map((p) => <PlaceCard key={p.id} part={p} save={saveFor(p.id)} />);
  return (
    <>
      <FabSection title="To organise" count={todo.filter((p) => organiseState(p) === "todo").length} empty={todo.length ? undefined : nothing("Every part is in its place.")}>
        {work && many.length > 0 && (
          <div className="flex flex-wrap gap-1.5" style={{ gridColumn: "1 / -1" }}>
            {many.map(([label, t]) => (
              <button key={label} type="button" className="btn min-h-10 gap-2 active:scale-[0.98] pointer-coarse:min-h-11" onClick={() => void putAll(label, t)}>
                <span>{`All to ${label}`}</span>
                <span className="font-mono text-xs text-muted tabular-nums">{t.parts.length}</span>
              </button>
            ))}
          </div>
        )}
        {cards(todo)}
      </FabSection>
      {away.length > 0 && (
        <FabSection title="In place" count={away.length} defaultOpen={false}>
          {cards(away)}
        </FabSection>
      )}
    </>
  );
}

// Only what it takes to put a part away: its picture, name, amount, status and place. No system name (Harel, 2026-12-26).
const PlaceCard = memo(function PlaceCard({ part, save }: { part: CardPart; save: SaveFn }) {
  const open = usePartDetails(part, save);
  return (
    <div
      id={`part-${part.id}`}
      data-part={partIds(part)}
      style={statusTint(computeStatus(part))}
      onClick={(e) => isCardBodyClick(e) && open()}
      className="card-interactive part-card flex min-w-0 cursor-pointer flex-col text-sm"
    >
      <div className="thumb-well relative flex aspect-[4/3] items-center justify-center">
        {part.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
          <img src={part.thumbUrl} alt="" loading="lazy" className="thumb-edge h-full w-full object-contain p-3" />
        ) : (
          <span className="text-xs text-muted">No thumbnail yet</span>
        )}
        <div className="absolute inset-x-2 bottom-2 flex">
          <ThumbStatus>
            <StatusField part={part} save={save} />
          </ThumbStatus>
        </div>
      </div>
      <div className="flex min-w-0 flex-col items-start gap-1.5 p-2.5">
        <div className="flex w-full min-w-0 items-baseline gap-2">
          <span dir="auto" translate="no" className="min-w-0 flex-1 truncate font-semibold text-fg" title={partTitle(part)}>
            {partTitle(part)}
          </span>
          <span className="font-mono text-xs font-bold text-fg-2 tabular-nums">×{part.quantity}</span>
        </div>
        <PlacePicker part={part} save={save} />
      </div>
    </div>
  );
});

// Without the system, whose drawer it is stands in the list above.
const PLACE: Record<KeptIn, string> = { pp: "P-P Box", machining: "Machining Box", qa: "QA Drawer", drawer: "Drawer" };

function PlacePicker({ part, save }: { part: CardPart; save: SaveFn }) {
  const work = useCan("work");
  const home = homeOf(part);
  const system = part.systemName;
  const now = (part.keptIn ?? null) as KeptIn | null;
  // Nobody said where it is: red (Harel, 2026-12-27).
  const tint = now ? KEPT_IN_COLOR[now] : "#dc2626";
  const order = [...KEPT_IN].sort((a, b) => Number(b === home) - Number(a === home));
  return (
    <>
      <select
        value={now ?? ""}
        disabled={!work}
        onChange={(e) => save({ keptIn: (e.target.value || null) as KeptIn | null })}
        aria-label="Where the part is"
        className="min-h-10 w-full min-w-0 cursor-pointer truncate rounded-lg border-2 bg-surface px-2 text-sm font-bold text-fg focus:outline-none focus-visible:border-accent"
        style={{ borderColor: tint, backgroundColor: `color-mix(in srgb, ${tint} ${now ? 16 : 30}%, var(--color-surface))` }}
      >
        <option value="">Where is it?</option>
        {order.map((k) => (
          <option key={k} value={k}>
            {keptInLabel(k, system)}
          </option>
        ))}
      </select>
      {/* Not where it belongs: a button that flags it and says it's there now (Harel, 2026-12-26).
          In its place: a line as tall as the button, so every card is the same height. */}
      {home && home !== now ? (
        <button
          type="button"
          disabled={!work}
          onClick={() => save({ keptIn: home })}
          className="flex min-h-10 w-full min-w-0 cursor-pointer items-center justify-center gap-1 rounded-lg bg-amber-400 px-1 text-[0.8125rem] font-bold tracking-tight text-black active:scale-[0.98] disabled:cursor-default"
        >
          <Icon name="alert" className="size-3.5 shrink-0" />
          <span className="truncate">{`To ${PLACE[home]}`}</span>
        </button>
      ) : (
        <span className="flex min-h-10 w-full items-center justify-center gap-1.5 text-xs text-muted">{home && <><CheckIcon className="size-3.5 shrink-0" /> In its place</>}</span>
      )}
    </>
  );
}
