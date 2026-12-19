"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { applyNaming } from "@/app/(app)/naming-actions";
import { partTitle, type CardPart } from "@/components/bom/types";
import { NAMING_GRAPH_EVENT, type NamingGraphDetail } from "@/components/dashboard/modelEvents";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { usePhone } from "@/components/ui/usePhone";
import { draftFromCodes, formatCode, guessSystemNumber, letterFor, MAX_GROUPS, placeDraft, sectionNames, yearCode, type NamingDraft } from "@/lib/naming/code";
import { addGroup, addSub, allIds, insertParts, keepKnown, LOOSE, partsOf, removeParts, removeSection, renameSection, togglePart, type SectionKey } from "@/lib/naming/draft";
import { suggestDraft } from "@/lib/naming/suggest";
import { safeAction } from "@/lib/safeAction";
import { isDone } from "@/lib/status";
import { RenameInOnshape } from "./RenameInOnshape";

// The Naming panel (plan/part-naming.md, Harel 2026-12-19): a system's parts numbered
// 1690-<yy>-<system><group><sub>-<nn><letter>, on the right like an Onshape feature dialog (a
// bottom sheet on a phone). While it's open a tap on a card, a row or a part in the 3D view adds
// the part to the open section (or takes it out); ⠿ drags it. ✓ sets the names in OrbitParts only;
// Rename in Onshape then lights up and waits to be pressed.

export type NamingSetup = { systemId: string; year: number; number: number | null };

const storeKey = (systemId: string) => `orbit-naming:${systemId}`;

// The panel's state, kept in BomView so the page's taps reach it.
export function useNamingDraft(parts: CardPart[], setup: NamingSetup | undefined, open: boolean) {
  const known = useMemo(() => new Set(parts.map((p) => p.id)), [parts]);
  const guess = useMemo(() => setup?.number ?? guessSystemNumber(parts.map(partTitle)) ?? 1, [setup?.number, parts]);
  const [number, setNumber] = useState(guess);
  const [draft, setDraft] = useState<NamingDraft>({ loose: [], groups: [] });
  const [active, setActive] = useState<SectionKey>(LOOSE);
  const [letters, setLetters] = useState<Record<string, string>>({});
  const loaded = useRef(false);
  // Opening: what this browser kept, else the codes the parts already have.
  useEffect(() => {
    if (!open || !setup) {
      loaded.current = false;
      return;
    }
    if (loaded.current) return;
    loaded.current = true;
    let kept: { draft: NamingDraft; number: number; letters: Record<string, string> } | null = null;
    try {
      kept = JSON.parse(localStorage.getItem(storeKey(setup.systemId)) ?? "null");
    } catch {}
    if (kept?.draft) {
      setDraft(keepKnown(kept.draft, known));
      setNumber(kept.number || guess);
      setLetters(kept.letters ?? {});
    } else {
      setDraft(draftFromCodes(parts.map((p) => ({ id: p.id, name: partTitle(p) })), guess));
      setNumber(guess);
      setLetters({});
    }
    setActive(LOOSE);
  }, [open, setup, known, parts, guess]);
  useEffect(() => {
    if (open && setup && loaded.current) localStorage.setItem(storeKey(setup.systemId), JSON.stringify({ draft, number, letters }));
  }, [open, setup, draft, number, letters]);
  const ids = useMemo(() => allIds(draft), [draft]);
  return {
    draft,
    setDraft,
    active,
    setActive,
    number,
    setNumber,
    letters,
    setLetters,
    ids,
    pick: (id: string) => setDraft((d) => togglePart(d, active, id)),
    add: (list: string[]) => setDraft((d) => insertParts(d, active, list.filter((id) => !allIds(d).includes(id)))),
    drop: (list: string[]) => setDraft((d) => removeParts(d, list)),
    forget: () => setup && localStorage.removeItem(storeKey(setup.systemId)),
  };
}
export type NamingState = ReturnType<typeof useNamingDraft>;

type Drag = { id: string; to: { key: SectionKey; index: number } | null };

export function NamingPanel({ parts, setup, state, onClose }: { parts: CardPart[]; setup: NamingSetup; state: NamingState; onClose: () => void }) {
  const router = useRouter();
  const phone = usePhone();
  const { draft, setDraft, active, setActive, number, setNumber, letters, setLetters } = state;
  const byId = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const yy = yearCode(setup.year);
  const [busy, setBusy] = useState<"apply" | "suggest" | null>(null);
  const [suggestNote, setSuggestNote] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Each part's new code, as placed now.
  const placed = useMemo(() => placeDraft(draft), [draft]);
  const codeOf = useMemo(() => {
    const m = new Map<string, { code: string; short: string; letter: string }>();
    for (const p of placed) {
      const at = { year: yy, system: number, group: p.group, sub: p.sub, n: p.n };
      const letter = letters[p.partId] || letterFor(partTitle(byId.get(p.partId) ?? { displayName: null, onshapeName: null }), { team: "1690", ...at });
      m.set(p.partId, { code: formatCode({ ...at, letter }), short: `${number}${p.group}${p.sub}-${String(p.n).padStart(2, "0")}`, letter });
    }
    return m;
  }, [placed, letters, byId, yy, number]);
  const changes = placed.filter((p) => {
    const part = byId.get(p.partId);
    return part && partTitle(part) !== codeOf.get(p.partId)!.code;
  });
  const waiting = parts.filter((p) => state.ids.includes(p.id));

  const apply = async () => {
    if (!changes.length) {
      toast("Nothing to rename: every part already has its code.");
      return;
    }
    // Drawings are matched to Onshape drawing tabs by code (drawing/drawingMatch.ts).
    const made = changes.map((p) => byId.get(p.partId)!).filter((p) => p.hasDrawing || p.fabFinishedAt || isDone(p) || p.doneProcess1 > 0);
    if (
      made.length &&
      !(await askConfirm({
        title: `Rename ${changes.length} part${changes.length === 1 ? "" : "s"}?`,
        body: `${made.length} of them already ${made.length === 1 ? "has a drawing or is" : "have drawings or are"} being made (${made
          .slice(0, 3)
          .map(partTitle)
          .join(", ")}${made.length > 3 ? ", …" : ""}). Their Onshape drawing tabs keep the old code until someone renames them.`,
        confirm: "Rename",
      }))
    )
      return;
    setBusy("apply");
    const r = await safeAction(() =>
      applyNaming({
        systemId: setup.systemId,
        number,
        names: changes.map((p) => ({ id: p.partId, name: codeOf.get(p.partId)!.code })),
        sections: sectionCodes(draft, number),
      }),
    );
    setBusy(null);
    if (r.error) toast(r.error, true);
    else {
      toast(r.message ?? "Named.");
      router.refresh();
    }
  };

  const suggest = async () => {
    if (state.ids.length && !(await askConfirm({ title: "Replace the list with a suggestion?", body: "Suggest sorts the system's made parts into groups from how they sit in the 3D model. What's in the panel now is replaced.", confirm: "Suggest" }))) return;
    // Made parts only; bought ones (COTS) join only when picked by hand (Harel, 2026-12-19).
    const candidates = parts.filter((p) => !p.isManual && !p.spareOf && p.classification !== "cots" && !p.removedFromCadAt);
    if (!candidates.length) {
      toast("No made parts to sort.", true);
      return;
    }
    setBusy("suggest");
    setSuggestNote("Reading the 3D model…");
    const graph = await new Promise<Parameters<NamingGraphDetail["resolve"]>[0] | undefined>((resolve) => {
      const detail: NamingGraphDetail = { partIds: candidates.map((p) => p.id), taken: false, resolve, progress: setSuggestNote };
      window.dispatchEvent(new CustomEvent<NamingGraphDetail>(NAMING_GRAPH_EVENT, { detail }));
      if (!detail.taken) resolve(undefined);
    });
    setBusy(null);
    setSuggestNote(null);
    if (graph === undefined) return toast("Suggest reads the 3D view above: wait for it to load (or build it), then try again.", true);
    if (!graph) return toast("The 3D model couldn't be read. Try again.", true);
    const seen = new Set(graph.parts.map((p) => p.id));
    const missing = candidates.filter((p) => !seen.has(p.id));
    const next = suggestDraft(
      graph.parts.map((p) => ({ ...p, name: partTitle(byId.get(p.id)!) })),
      graph.links,
    );
    // Parts the 3D model doesn't have go at the end, to place by hand.
    setDraft({ ...next, loose: [...next.loose, ...missing.map((p) => p.id)] });
    setLetters({});
    setActive(LOOSE);
    toast(`Suggested ${next.groups.length || 1} group${next.groups.length === 1 ? "" : "s"}${missing.length ? `; ${missing.length} part${missing.length === 1 ? "" : "s"} not in the 3D model are at the top` : ""}. Drag to fix.`);
  };

  // Dragging ⠿: the row under the finger says where it lands.
  const onDragMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-name-row],[data-name-head]");
    const list = listRef.current;
    if (list) {
      const r = list.getBoundingClientRect();
      if (e.clientY < r.top + 24) list.scrollBy(0, -8);
      else if (e.clientY > r.bottom - 24) list.scrollBy(0, 8);
    }
    if (!el) return;
    const key = el.dataset.key!;
    if (el.dataset.nameHead !== undefined) return setDrag({ ...drag, to: { key, index: 0 } });
    const box = el.getBoundingClientRect();
    const index = Number(el.dataset.index) + (e.clientY > box.top + box.height / 2 ? 1 : 0);
    setDrag({ ...drag, to: { key, index } });
  };
  const onDragEnd = () => {
    if (drag?.to) setDraft((d) => insertParts(d, drag.to!.key, [drag.id], drag.to!.index));
    setDrag(null);
  };

  const row = (id: string, key: SectionKey, index: number, depth: number) => {
    const part = byId.get(id);
    if (!part) return null;
    const c = codeOf.get(id)!;
    const target = drag?.to?.key === key && drag.to.index === index;
    const after = drag?.to?.key === key && drag.to.index === index + 1 && index === partsOf(draft, key).length - 1;
    return (
      <div
        key={id}
        data-name-row=""
        data-key={key}
        data-index={index}
        className={`group flex h-9 items-center gap-1.5 border-t-2 pr-1 text-sm ${target ? "border-accent" : "border-transparent"} ${after ? "border-b-2 border-b-accent" : ""} ${drag?.id === id ? "opacity-40" : ""}`}
        style={{ paddingLeft: `${0.25 + depth * 0.9}rem` }}
      >
        <button
          type="button"
          aria-label={`Drag ${partTitle(part)}`}
          className="flex h-8 w-6 shrink-0 cursor-grab touch-none items-center justify-center text-subtle hover:text-fg active:cursor-grabbing"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag({ id, to: null });
          }}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={() => setDrag(null)}
        >
          ⠿
        </button>
        <span className="w-[3.75rem] shrink-0 font-mono text-xs tabular-nums text-fg-2">{c.short}</span>
        <input
          aria-label="Version letter"
          value={c.letter}
          maxLength={2}
          onChange={(e) => {
            const v = e.target.value.toUpperCase().replace(/[^A-Z]/g, "");
            setLetters((l) => ({ ...l, [id]: v }));
          }}
          className="h-7 w-8 shrink-0 rounded border border-line bg-surface text-center font-mono text-xs font-semibold uppercase focus:border-accent focus:outline-none pointer-coarse:h-8"
        />
        <span dir="auto" className="min-w-0 flex-1 truncate text-xs text-muted" title={partTitle(part)}>
          {partTitle(part)}
        </span>
        <button type="button" aria-label="Take out" className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-subtle opacity-60 hover:bg-raised hover:text-rose-500 group-hover:opacity-100 pointer-coarse:opacity-100" onClick={() => state.drop([id])}>
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  };

  const head = (key: SectionKey, code: string, name: string | null, depth: number, actions: React.ReactNode, count: number) => {
    const on = active === key;
    return (
      <div
        data-name-head=""
        data-key={key}
        onClick={() => setActive(key)}
        className={`flex h-9 cursor-pointer items-center gap-1.5 border-l-[3px] pr-2 text-sm ${on ? "border-accent bg-accent/10" : "border-transparent bg-raised/60 hover:bg-raised"} ${drag?.to?.key === key && drag.to.index === 0 && !count ? "ring-2 ring-inset ring-accent" : ""}`}
        style={{ paddingLeft: `${0.25 + depth * 0.9}rem` }}
        title={on ? "Picked parts go here" : "Tap to pick parts into this section"}
      >
        <span className="w-[2.25rem] shrink-0 pl-1 font-mono text-xs font-semibold tabular-nums">{code}</span>
        {name === null ? (
          <span className="min-w-0 flex-1 truncate text-xs text-muted">No group</span>
        ) : (
          <input
            value={name}
            placeholder="Name (optional)"
            onClick={(e) => e.stopPropagation()}
            onFocus={() => setActive(key)}
            onChange={(e) => setDraft((d) => renameSection(d, key, e.target.value))}
            className="h-7 min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 text-xs hover:border-line focus:border-accent focus:bg-surface focus:outline-none"
          />
        )}
        <span className="shrink-0 text-xs text-subtle tabular-nums">{count}</span>
        {actions}
      </div>
    );
  };

  const smallBtn = "flex h-7 shrink-0 items-center justify-center rounded px-1.5 text-xs text-subtle hover:bg-surface hover:text-fg active:scale-[0.98] pointer-coarse:h-8";
  const sections = (
    <>
      {head(LOOSE, `${number}00`, null, 0, null, draft.loose.length)}
      {draft.loose.map((id, i) => row(id, LOOSE, i, 0))}
      {draft.groups.slice(0, MAX_GROUPS).map((g, gi) => {
        const gk = `g:${g.id}`;
        const total = g.parts.length + g.subs.reduce((n, s) => n + s.parts.length, 0);
        return (
          <div key={g.id}>
            {head(
              gk,
              `${number}${gi + 1}0`,
              g.name,
              0,
              <>
                {g.subs.length < MAX_GROUPS && (
                  <button
                    type="button"
                    className={smallBtn}
                    title="Add a sub-group"
                    onClick={(e) => {
                      e.stopPropagation();
                      const r = addSub(draft, g.id);
                      setDraft(r.draft);
                      if (r.key) setActive(r.key);
                    }}
                  >
                    + Sub
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Remove group"
                  className={smallBtn}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDraft(removeSection(draft, gk));
                    if (active === gk || g.subs.some((s) => active === `s:${s.id}`)) setActive(LOOSE);
                  }}
                >
                  <Icon name="close" className="h-3.5 w-3.5" />
                </button>
              </>,
              total,
            )}
            {g.parts.map((id, i) => row(id, gk, i, 1))}
            {g.subs.slice(0, MAX_GROUPS).map((s, si) => {
              const sk = `s:${s.id}`;
              return (
                <div key={s.id}>
                  {head(
                    sk,
                    `${number}${gi + 1}${si + 1}`,
                    s.name,
                    1,
                    <button
                      type="button"
                      aria-label="Remove sub-group"
                      className={smallBtn}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDraft(removeSection(draft, sk));
                        if (active === sk) setActive(gk);
                      }}
                    >
                      <Icon name="close" className="h-3.5 w-3.5" />
                    </button>,
                    s.parts.length,
                  )}
                  {s.parts.map((id, i) => row(id, sk, i, 2))}
                </div>
              );
            })}
          </div>
        );
      })}
    </>
  );

  return (
    <aside
      aria-label="Naming"
      className={`fixed z-40 flex flex-col border-line-strong bg-surface shadow-2xl ${
        phone ? "inset-x-0 bottom-0 max-h-[55vh] rounded-t-xl border-t" : "right-0 bottom-0 top-[var(--topbar-h)] w-[22rem] border-l"
      }`}
    >
      {/* Onshape's feature dialog: the name, then ✓ and ✕ on the right. */}
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
        <span className="font-semibold">Naming</span>
        <span className="text-xs text-subtle tabular-nums">{state.ids.length} parts</span>
        <button
          type="button"
          onClick={apply}
          disabled={!!busy}
          title={changes.length ? `Rename ${changes.length} part${changes.length === 1 ? "" : "s"} in OrbitParts` : "Every part already has its code"}
          aria-label="Apply names"
          className="ml-auto flex h-8 w-9 items-center justify-center rounded-md bg-emerald-600 text-white hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50 pointer-coarse:h-9"
        >
          {busy === "apply" ? <Icon name="clock" className="h-4 w-4" /> : <CheckIcon className="h-4 w-4" />}
        </button>
        <button type="button" onClick={onClose} aria-label="Close Naming" className="flex h-8 w-9 items-center justify-center rounded-md border border-line-strong text-fg-2 hover:bg-raised active:scale-[0.98] pointer-coarse:h-9">
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>
      <div className="shrink-0 space-y-2 border-b border-line px-3 py-2">
        <div className="flex items-center gap-1 font-mono text-sm tabular-nums">
          <span className="text-subtle">1690-{yy}-</span>
          <select aria-label="System number" value={number} onChange={(e) => setNumber(Number(e.target.value))} className="input h-8 w-auto px-1.5 py-0 font-mono">
            {Array.from({ length: 9 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <span className="text-subtle">xx-nnA</span>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn h-8 flex-1 justify-center text-xs" onClick={suggest} disabled={!!busy}>
            <Icon name="spark" className="h-3.5 w-3.5" />
            {busy === "suggest" ? (suggestNote ?? "Suggesting…") : "Suggest"}
          </button>
          <button
            type="button"
            className="btn h-8 flex-1 justify-center text-xs"
            disabled={draft.groups.length >= MAX_GROUPS}
            onClick={() => {
              const r = addGroup(draft);
              setDraft(r.draft);
              if (r.key) setActive(r.key);
            }}
          >
            + Group
          </button>
        </div>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-1 select-none">
        {sections}
        <p className="px-3 py-3 text-xs text-subtle">
          {state.ids.length ? "Tap parts on the page or in the 3D view to add them to the highlighted section. Drag ⠿ to reorder." : "Tap parts on the page or in the 3D view, in order, or press Suggest."}
        </p>
      </div>
      <div className="shrink-0 space-y-1.5 border-t border-line px-3 py-2">
        {changes.length > 0 && (
          <p className="text-xs text-muted tabular-nums">
            ✓ renames {changes.length} part{changes.length === 1 ? "" : "s"} in OrbitParts.
          </p>
        )}
        <RenameInOnshape parts={waiting} label />
      </div>
    </aside>
  );
}

// Every section's code (31, 311…) with its name ("" to clear it), for assembly_subs.
function sectionCodes(draft: NamingDraft, number: number) {
  const named = new Map(sectionNames(draft, number).map((s) => [s.code, s.name]));
  const out: { code: string; name: string }[] = [];
  draft.groups.slice(0, MAX_GROUPS).forEach((g, gi) => {
    out.push({ code: `${number}${gi + 1}`, name: named.get(`${number}${gi + 1}`) ?? "" });
    g.subs.slice(0, MAX_GROUPS).forEach((_, si) => out.push({ code: `${number}${gi + 1}${si + 1}`, name: named.get(`${number}${gi + 1}${si + 1}`) ?? "" }));
  });
  return out;
}
