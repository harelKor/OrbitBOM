"use client";

import { useEffect, useMemo, useState } from "react";
import { askAboutStep, settleStep } from "@/app/(app)/robots/[robotId]/assembly/actions";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { PopupMenu } from "@/components/ui/PopupMenu";
import { toast } from "@/components/ui/Toaster";
import { ASK_KINDS, askedOf, type Ask, type AskKind } from "@/lib/assembly/asks";
import type { StepChange } from "@/lib/assembly/drawnSave";
import { CHANGE_WORDS } from "@/lib/assembly/drawn";
import type { Place } from "@/lib/assembly/groups";
import { stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { safeAction } from "@/lib/safeAction";

// "?" on a sentence: what a builder didn't get there, in one press; CAD sees it on the sentence, and Claude's
// next session draws the picture again (plan/assembly-build-map.md, Harel 2027-01-01). With it, what else makes
// CAD look at an approved step: its parts changed in CAD, or Claude's new pictures wait.

export type Changes = Record<string, StepChange[]>;
export type AskFor = {
  asks: readonly Ask[];
  me?: string;
  onAsk?: (shot: string, kind: AskKind | null) => void; // left out: who can't ask here (a draft, no team)
  onFixed?: (shot: string) => void; // who writes steps
};
const KINDS = Object.keys(ASK_KINDS) as AskKind[];

export function AskButton({ shot, ask }: { shot: string; ask: AskFor }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  if (!ask.onAsk) return null;
  const mine = ask.asks.find((a) => a.shot === shot && a.member === ask.me)?.kind;
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.right - 224, y: r.bottom + 4 });
        }}
        aria-haspopup="menu"
        aria-label={mine ? `You asked: ${ASK_KINDS[mine]}` : "Something isn't clear here"}
        title={mine ? `You asked: ${ASK_KINDS[mine]}` : "Something isn't clear here"}
        className="press group flex w-11 shrink-0 items-center justify-center self-stretch"
      >
        <span className={`flex h-7 w-7 items-center justify-center rounded-full border text-sm font-bold ${mine ? "border-amber-500 bg-amber-500 text-black" : "border-line-strong text-muted group-hover:bg-raised group-hover:text-fg"}`}>?</span>
      </button>
      {at && (
        <PopupMenu
          {...at}
          label="What isn't clear?"
          title={mine ? `You asked: ${ASK_KINDS[mine]}` : "What isn't clear? CAD gets it"}
          groups={[KINDS.filter((k) => k !== mine).map((k) => ({ label: ASK_KINDS[k], run: () => ask.onAsk!(shot, k) })), mine ? [{ label: "It's clear now", run: () => ask.onAsk!(shot, null) }] : []]}
          onClose={() => setAt(null)}
        />
      )}
    </>
  );
}

// Under a sentence somebody asked about, for who can fix it.
export function Asked({ shot, ask }: { shot: string; ask: AskFor }) {
  const list = ask.onFixed ? askedOf(ask.asks, shot) : [];
  if (!list.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-amber-500/40 bg-amber-500/10 py-1.5 pr-1.5 pl-3 text-sm">
      <p className="flex min-w-0 flex-1 flex-wrap gap-x-3">
        {list.map((a) => (
          <span key={a.kind}>
            <span className="font-semibold text-warn">{ASK_KINDS[a.kind]}</span>
            {a.by.length > 0 && <span translate="no" className="text-fg-2">{` ${a.by.join(", ")}`}</span>}
          </span>
        ))}
      </p>
      <button type="button" className="btn h-9 px-3 text-sm" onClick={() => ask.onFixed!(shot)}>
        Fixed
      </button>
    </div>
  );
}

// What CAD changed in the steps since their pictures were drawn, asked for once the page is up and again when a
// step was saved. Only for who writes steps; nothing when it can't be read.
export function useChanges(robotId: string, on: boolean, steps: readonly AssemblyStep[]): { changes: Changes; again: () => void } {
  const [changes, setChanges] = useState<Changes>({});
  const [n, setN] = useState(0);
  const word = useMemo(() => (on ? steps.map((s) => `${s.id}${s.updatedAt}`).join() : ""), [on, steps]);
  useEffect(() => {
    if (!word) return;
    let gone = false;
    const t = setTimeout(async () => {
      const r = await fetch(`/api/robots/${robotId}/assembly/changed`, { method: "POST" }).catch(() => null);
      const got = r?.ok ? ((await r.json().catch(() => null)) as { steps?: Changes } | null) : null;
      if (!gone && got?.steps) setChanges(got.steps);
    }, 1500);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [robotId, word, n]);
  return { changes, again: () => setN((x) => x + 1) };
}

// The presses, with what each says when it's saved.
export function useAsks(robotId: string, again: () => void) {
  const [busy, setBusy] = useState(false);
  const press = async (run: () => Promise<{ error?: string }>, said: string) => {
    setBusy(true);
    const r = await safeAction(run);
    setBusy(false);
    toast(r.error ?? said, !!r.error);
    return !r.error;
  };
  return {
    busy,
    ask: (id: string, shot: string, kind: AskKind | null) => void press(() => askAboutStep(robotId, id, shot, kind), kind ? "Sent to CAD" : "Taken back"),
    fixed: (id: string, shot: string) => void press(() => settleStep(robotId, id, { fixed: shot }), "Fixed"),
    pictures: (id: string, what: "use" | "keep") => void press(() => settleStep(robotId, id, { pictures: what }), what === "use" ? "Everyone sees the new pictures" : "The old pictures stay"),
    stillRight: async (id: string) => {
      if (await press(() => settleStep(robotId, id, { still: "right" }), "Kept as they are")) again();
    },
  };
}

// On an open step, before its words: Claude's new pictures, or what CAD changed since these were drawn.
export function StepNews({ step, asks, changes, busy, onPictures, onRight }: { step: AssemblyStep; asks: readonly Ask[]; changes: readonly StepChange[] | undefined; busy: boolean; onPictures: (what: "use" | "keep") => void; onRight: () => void }) {
  if (step.redrawn) {
    const kinds = [...new Set(asks.map((a) => a.kind))];
    return (
      <Strip
        text={
          <>
            <span className="font-semibold text-warn">New pictures, only the CAD Team sees them yet</span>
            {kinds.map((k) => (
              <span key={k} className="text-fg-2">{ASK_KINDS[k]}</span>
            ))}
          </>
        }
      >
        <button type="button" className="btn h-9 px-3 text-sm" disabled={busy} onClick={() => onPictures("keep")}>
          Keep the old ones
        </button>
        <button type="button" className="btn-primary h-9 px-3 text-sm" disabled={busy} onClick={() => onPictures("use")}>
          Use them
        </button>
      </Strip>
    );
  }
  if (!changes?.length) return null;
  return (
    <Strip
      text={
        <>
          <span className="font-semibold text-warn">Changed in CAD since these pictures</span>
          {changes.slice(0, 6).map((c, i) => (
            <span key={i}>
              <span translate="no" dir="auto">{c.name}</span> <span className="text-fg-2">{CHANGE_WORDS[c.how]}</span>
            </span>
          ))}
          {changes.length > 6 && <span className="text-fg-2">{`and ${changes.length - 6} more`}</span>}
        </>
      }
    >
      <button type="button" className="btn h-9 px-3 text-sm" disabled={busy} onClick={onRight}>
        Still right
      </button>
    </Strip>
  );
}
const Strip = ({ text, children }: { text: React.ReactNode; children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center gap-2 border-t border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
    <p className="flex min-w-0 flex-1 basis-60 flex-wrap gap-x-3">{text}</p>
    {children}
  </div>
);

// Over the steps, for who writes them: the approved ones to look at, here and in what this place holds. On the
// robot's own column one line a system.
export function ToLook({ book, data, place, changes, onGo, onOpen }: { book: Book; data: AssemblyData; place: Place; changes: Changes; onGo: (p: Place, stepId: string) => void; onOpen: (p: Place) => void }) {
  const lang = useLang();
  const [all, setAll] = useState(false);
  const look = data.steps.flatMap((s) => {
    if (s.draft || (place.systemId && s.systemId !== place.systemId) || (place.sub && s.subCode !== place.sub)) return [];
    const asked = data.asks?.[s.id]?.length ?? 0;
    return asked || s.redrawn || changes[s.id]?.length ? [{ s, asked }] : [];
  });
  if (!look.length) return null;
  const chip = "press flex max-w-64 items-center gap-1.5 rounded-md border border-amber-500/60 px-2 py-0.5 font-semibold text-warn hover:bg-amber-500/10 active:scale-[0.98] pointer-coarse:min-h-9";
  const MOST = 6;
  const here = place.systemId ? look : look.filter((x) => !x.s.systemId);
  const systems = place.systemId ? [] : book.systems.flatMap((sys) => {
    const n = look.filter((x) => x.s.systemId === sys.id).length;
    return n ? [{ ...sys, n }] : [];
  });
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
      <span className="mr-1.5 font-semibold text-warn">{look.length === 1 ? "1 step to look at" : `${look.length} steps to look at`}</span>
      {(all ? here : here.slice(0, MOST)).map(({ s, asked }) => {
        const at = { systemId: s.systemId, sub: s.subCode };
        const why = s.redrawn ? "New pictures wait" : asked ? "Somebody asked about it" : "Changed in CAD";
        return (
          <button key={s.id} type="button" className={chip} title={why} onClick={() => onGo(at, s.id)}>
            <Icon name={s.redrawn ? "image" : asked ? "help" : "cube"} className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 truncate">
              <span className="tabular-nums">{book.steps(at).indexOf(s) + 1}.</span> <span translate="no" dir="auto">{stepTitle(book, s, lang)}</span>
            </span>
          </button>
        );
      })}
      {here.length > MOST && !all && (
        <button type="button" className={chip} onClick={() => setAll(true)}>
          {`+${here.length - MOST}`}
        </button>
      )}
      {systems.map((sys) => (
        <button key={sys.id} type="button" className={chip} onClick={() => onOpen({ systemId: sys.id, sub: null })}>
          <span translate="no" className="truncate">{sys.name}</span> <span className="tabular-nums">{sys.n}</span>
        </button>
      ))}
    </div>
  );
}
