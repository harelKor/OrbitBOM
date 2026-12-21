"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { approveParts, rejectParts, suggestPart } from "@/app/(app)/robots/[robotId]/review/actions";
import { useCan } from "@/components/shell/ModeContext";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { SuggestIcon } from "@/components/ui/SuggestIcon";
import { toast } from "@/components/ui/Toaster";
import { partTitle, type CardPart } from "./types";

// What this browser just did to a part's suggestion (true: suggested, false: approved or
// rejected), shown until the page's next data says the same, or says something new (a suggestion
// that came in since, from Claude or the Suggest bar). `server`: what the page said when it was
// set. Kept outside the card so it survives the card re-mounting when the BOM re-sorts.
const overrides = new Map<string, { on: boolean; server: boolean }>();
const listeners = new Set<() => void>([() => void overridesVersion++]);
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
// Bumped on every change, so useWaitingParts sees one.
let overridesVersion = 0;
const setOverride = (id: string, on: boolean | null, server = false) => {
  if (on === null) overrides.delete(id);
  else overrides.set(id, { on, server });
  listeners.forEach((l) => l());
};

// The Approve deck decided these parts: their cards drop ✓ / ✕ at once, before the server answers.
export function markDecided(ids: string[], server = true) {
  for (const id of ids) overrides.set(id, { on: false, server });
  listeners.forEach((l) => l());
}

// The deck's Back took a decision back before it was sent: the part's suggestion waits again.
export function markWaiting(id: string) {
  setOverride(id, true, true);
}

// The parts whose suggestion still waits, as this browser knows it (for the toolbar's Approve).
export function useWaitingParts<P extends Pick<CardPart, "id" | "review" | "isManual">>(parts: P[]): P[] {
  const version = useSyncExternalStore(subscribe, () => overridesVersion, () => 0);
  return useMemo(() => parts.filter((p) => !p.isManual && (overrides.get(p.id)?.on ?? !!p.review)), [parts, version]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Whether a part's suggestion still waits, as this browser knows it (its ✓ / ✕ just now count).
export function useReviewWaiting(part: Pick<CardPart, "id" | "review">) {
  const override = useSyncExternalStore(subscribe, () => overrides.get(part.id)?.on, () => undefined);
  return override ?? !!part.review;
}

// Suggest and its ✓ / ✕, at a card thumbnail's bottom-right and a List row's right end. A part
// with a suggestion waiting in To Review (from here, the Suggest bar, Suggest setup, auto-link or a
// member's Claude) shows ✓ (Approve) and ✕ (Reject: the old values come back); an Undefined part
// with none shows Suggest, which runs the rules on it and turns into ✓ / ✕. The part window keeps
// its own Suggest with the full "old → new" rows.
export function CardSuggest({ part, variant = "card" }: { part: CardPart; variant?: "card" | "row" }) {
  const review = useCan("review");
  const override = useSyncExternalStore(subscribe, () => overrides.get(part.id)?.on, () => undefined);
  const [busy, setBusy] = useState<"suggest" | "approve" | "reject" | null>(null);
  const fromServer = !!part.review;
  // The page's data caught up: drop what this browser remembered.
  useEffect(() => {
    const o = overrides.get(part.id);
    if (o && (o.on === fromServer || o.server !== fromServer)) setOverride(part.id, null);
  }, [part.id, fromServer]);
  if (!review || part.isManual || part.memberIds) return null;
  const waiting = override ?? fromServer;
  if (!waiting && part.classification !== "undefined") return null;

  const run = async (e: React.MouseEvent, kind: "suggest" | "approve" | "reject") => {
    e.stopPropagation();
    setBusy(kind);
    try {
      const r = kind === "suggest" ? await suggestPart(part.id) : kind === "approve" ? await approveParts([part.id]) : await rejectParts([part.id]);
      if (r.error) return toast(r.error, true);
      // Suggest's "nothing to suggest" comes back as a message; anything else waits in To Review.
      if (kind !== "suggest" || !r.message) setOverride(part.id, kind === "suggest", fromServer);
      if (r.message) toast(r.message);
    } finally {
      setBusy(null);
    }
  };

  const btn =
    variant === "card"
      ? "overlay-btn active:scale-[0.98] disabled:opacity-50"
      : "press flex h-8 w-8 items-center justify-center rounded-full border border-line-strong bg-raised text-fg-2 hover:border-sky-400/40 active:scale-[0.98] disabled:opacity-50";
  if (!waiting) {
    return (
      <button
        type="button"
        onClick={(e) => run(e, "suggest")}
        disabled={!!busy}
        className={`${btn} text-amber-500 ${busy ? "animate-pulse" : ""}`}
        aria-label={`Suggest setup for ${partTitle(part)}`}
        title="Suggest: guess the type, material, machines and inventory item"
      >
        <SuggestIcon />
      </button>
    );
  }
  return (
    <span className="flex items-center gap-1">
      {part.rounded && (
        <span className="rounded-full bg-amber-400/90 px-1.5 text-xs font-bold text-amber-950 shadow-sm" title="Rounded to nearest: no stock item fits exactly (see the part window)">
          ≈
        </span>
      )}
      <button
        type="button"
        onClick={(e) => run(e, "approve")}
        disabled={!!busy}
        className={`${btn} border-emerald-400/70 text-emerald-500 hover:border-emerald-500 hover:bg-emerald-500 hover:text-white ${busy === "approve" ? "animate-pulse" : ""}`}
        aria-label={`Approve the suggestion for ${partTitle(part)}`}
        title="Approve: keep the suggested values"
      >
        <CheckIcon className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={(e) => run(e, "reject")}
        disabled={!!busy}
        className={`${btn} border-rose-400/70 text-rose-500 hover:border-rose-600 hover:bg-rose-600 hover:text-white ${busy === "reject" ? "animate-pulse" : ""}`}
        aria-label={`Reject the suggestion for ${partTitle(part)}`}
        title="Reject: put the old values back"
      >
        <Icon name="close" />
      </button>
    </span>
  );
}
