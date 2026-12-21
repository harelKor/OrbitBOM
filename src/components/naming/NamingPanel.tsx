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
import {
  draftFromCodes,
  formatCode,
  formatPrototypeCode,
  guessSystemNumber,
  letterFor,
  MAX_GROUPS,
  parseCode,
  parsePrototypeCode,
  placeDraft,
  prototypeDraftFromCodes,
  prototypeTextOf,
  prototypeToken,
  systemDigit,
  textOf,
  withText,
  yearCode,
  type NamingDraft,
} from "@/lib/naming/code";
import { addGroup, addSub, allIds, insertParts, keepKnown, LOOSE, moveGroup, moveSub, partsOf, removeParts, removeSection, sectionParts, togglePart, type SectionKey } from "@/lib/naming/draft";
import { suggestDraft } from "@/lib/naming/suggest";
import { safeAction } from "@/lib/safeAction";
import { isDone } from "@/lib/status";
import { RenameInOnshape } from "./RenameInOnshape";
import { announceRenames } from "./RenameWindow";

// The Naming panel (plan/part-naming.md, Harel 2026-12-19): a system's parts numbered
// 1690-<yy>-<system><group><sub>-<nn><letter>, on the right like an Onshape feature dialog (a
// bottom sheet on a phone). While it's open a tap on a card, a row or a part in the 3D view adds
// the part to the open section (or takes it out). Parts are small cards with their pictures, dragged
// by any part of the card; groups and sub-groups drag by their heads, which renumbers them. ✓ sets
// the names in OrbitParts; a window then offers to rename them in Onshape. A tap on a card or a
// section's head lights that part or section orange in the page's 3D view (Harel, 2026-12-20); the
// rest of the panel's parts stay green.

// `prototype`: a Prototypes entry's prototype (Harel, 2026-12-20): its codes are simpler,
// 1690-<yy>-<prototype name>-<nn>, no letter, no groups.
export type NamingSetup = { systemId: string; year: number; systemName: string; prototype?: boolean };

const storeKey = (systemId: string) => `orbit-naming:${systemId}`;
// What the 3D view lights orange: one part, or a section's parts.
type Focus = { part: string } | { section: SectionKey } | null;
type Kept = { draft: NamingDraft; letters?: Record<string, string>; nums?: Record<string, number>; texts?: Record<string, string> };

// The name a part had before it got a code: the words beside its code, from Onshape's name first.
const originalName = (p: CardPart, prototype = false) => {
  const words = prototype ? prototypeTextOf : textOf;
  return words(p.onshapeName) || words(p.displayName) || null;
};

// The panel's state, kept in BomView so the page's taps reach it.
export function useNamingDraft(parts: CardPart[], setup: NamingSetup | undefined, open: boolean) {
  const known = useMemo(() => new Set(parts.map((p) => p.id)), [parts]);
  // The system's digit is its name's (systems are named "300", "200"…, Harel 2026-12-19); a system
  // named otherwise falls back on the codes its parts already have.
  const number = useMemo(() => (setup ? (systemDigit(setup.systemName) ?? guessSystemNumber(parts.map(partTitle))) : null), [setup, parts]);
  const [draft, setDraft] = useState<NamingDraft>({ loose: [], groups: [] });
  const [active, setActive] = useState<SectionKey>(LOOSE);
  const [letters, setLetters] = useState<Record<string, string>>({});
  const [nums, setNums] = useState<Record<string, number>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [focus, setFocus] = useState<Focus>(null);
  const loaded = useRef(false);
  // Opening: what this browser kept, else the codes the parts already have.
  useEffect(() => {
    if (!open || !setup) {
      loaded.current = false;
      return;
    }
    if (loaded.current) return;
    loaded.current = true;
    let kept: Kept | null = null;
    try {
      kept = JSON.parse(localStorage.getItem(storeKey(setup.systemId)) ?? "null");
    } catch {}
    if (kept?.draft) {
      setDraft(keepKnown(kept.draft, known));
      setLetters(kept.letters ?? {});
      setNums(kept.nums ?? {});
      setTexts(kept.texts ?? {});
    } else {
      const named = parts.map((p) => ({ id: p.id, name: partTitle(p) }));
      const proto = !!setup.prototype;
      const next = proto ? prototypeDraftFromCodes(named, prototypeToken(setup.systemName)) : number ? draftFromCodes(named, number) : { loose: [], groups: [] };
      // Numbers that don't follow on from their place, and words beside the codes, stay as they are.
      const byId = new Map(named.map((p) => [p.id, p.name]));
      const n: Record<string, number> = {};
      const t: Record<string, string> = {};
      for (const p of placeDraft(next)) {
        const name = byId.get(p.partId);
        const c = proto ? parsePrototypeCode(name) : parseCode(name);
        if (c && c.n !== p.n) n[p.partId] = c.n;
        const words = proto ? prototypeTextOf(name) : textOf(name);
        if (words) t[p.partId] = words;
      }
      setDraft(next);
      setLetters({});
      setNums(n);
      setTexts(t);
    }
    setActive(LOOSE);
    setFocus(null);
  }, [open, setup, known, parts, number]);
  useEffect(() => {
    if (open && setup && loaded.current) localStorage.setItem(storeKey(setup.systemId), JSON.stringify({ draft, letters, nums, texts } satisfies Kept));
  }, [open, setup, draft, letters, nums, texts]);
  const ids = useMemo(() => allIds(draft), [draft]);
  // Follows the draft: a part added to the lit section lights too; a part taken out goes dark.
  const focusIds = useMemo(() => {
    if (!focus) return null;
    if ("part" in focus) return ids.includes(focus.part) ? [focus.part] : null;
    const list = sectionParts(draft, focus.section);
    return list.length ? list : null;
  }, [focus, draft, ids]);
  return {
    draft,
    setDraft,
    active,
    setActive,
    number,
    letters,
    setLetters,
    nums,
    setNums,
    texts,
    setTexts,
    ids,
    focus,
    setFocus,
    focusIds,
    pick: (id: string) => setDraft((d) => togglePart(d, active, id)),
    add: (list: string[]) => setDraft((d) => insertParts(d, active, list.filter((id) => !allIds(d).includes(id)))),
    drop: (list: string[]) => setDraft((d) => removeParts(d, list)),
    forget: () => setup && localStorage.removeItem(storeKey(setup.systemId)),
  };
}
export type NamingState = ReturnType<typeof useNamingDraft>;

// What's being dragged and where it would land.
type Dragged = { kind: "part"; id: string } | { kind: "group"; id: string } | { kind: "sub"; id: string };
type Target = { key: SectionKey; index: number } | { group: number } | { groupId: string; index: number };
type Drag = { what: Dragged; to: Target | null };

const without = <T,>(all: Record<string, T>, id: string): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id));

const HOLD_MS = 300; // a finger holds a card this long to pick it up; a quick swipe scrolls
const MOVE_PX = 6; // a mouse moves this far before a press becomes a drag

export function NamingPanel({ parts, setup, state, onClose }: { parts: CardPart[]; setup: NamingSetup; state: NamingState; onClose: () => void }) {
  const router = useRouter();
  const phone = usePhone();
  const { draft, setDraft, active, setActive, number, letters, setLetters, nums, setNums, texts, setTexts } = state;
  const byId = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const yy = yearCode(setup.year);
  const proto = !!setup.prototype;
  const token = prototypeToken(setup.systemName);
  const sys = number ?? "?";
  const [busy, setBusy] = useState<"apply" | "suggest" | null>(null);
  const [suggestNote, setSuggestNote] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const moved = useRef(false); // the press became a drag: its click doesn't pick a section
  const listRef = useRef<HTMLDivElement>(null);

  // Each part's new name, as placed now.
  const placed = useMemo(() => placeDraft(draft, nums), [draft, nums]);
  const codeOf = useMemo(() => {
    const m = new Map<string, { name: string; section: string; n: number; typed: boolean; letter: string; clash: boolean }>();
    const seen = new Map<string, number>();
    for (const p of placed) seen.set(`${p.group}${p.sub}-${p.n}`, (seen.get(`${p.group}${p.sub}-${p.n}`) ?? 0) + 1);
    for (const p of placed) {
      if (proto) {
        m.set(p.partId, { name: withText(formatPrototypeCode(yy, token, p.n), texts[p.partId]), section: `1690-${yy}-${token}`, n: p.n, typed: p.typed, letter: "", clash: seen.get(`${p.group}${p.sub}-${p.n}`)! > 1 });
        continue;
      }
      const at = { year: yy, system: number ?? 0, group: p.group, sub: p.sub, n: p.n };
      const letter = letters[p.partId] || letterFor(partTitle(byId.get(p.partId) ?? { displayName: null, onshapeName: null }), { team: "1690", ...at });
      m.set(p.partId, {
        name: withText(formatCode({ ...at, letter }), texts[p.partId]),
        section: `${sys}${p.group}${p.sub}`,
        n: p.n,
        typed: p.typed,
        letter,
        clash: seen.get(`${p.group}${p.sub}-${p.n}`)! > 1,
      });
    }
    return m;
  }, [placed, letters, texts, byId, yy, number, sys, proto, token]);
  const changes = placed.filter((p) => {
    const part = byId.get(p.partId);
    return part && partTitle(part) !== codeOf.get(p.partId)!.name;
  });
  const clashes = placed.filter((p) => codeOf.get(p.partId)!.clash).length;
  const waiting = parts.filter((p) => state.ids.includes(p.id));

  const apply = async () => {
    if (proto ? !token : !number) return toast(proto ? "Give the prototype a name to number its parts." : `Name the system by its number (300, 200…) to number its parts: "${setup.systemName}" has none.`, true);
    if (clashes) return toast("Two parts share a number: change one.", true);
    if (!changes.length) return toast("Nothing to rename: every part already has this name.");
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
    const names = changes.map((p) => ({ id: p.partId, name: codeOf.get(p.partId)!.name }));
    const r = await safeAction(() => applyNaming({ systemId: setup.systemId, names }));
    setBusy(null);
    if (r.error) return toast(r.error, true);
    toast(r.message ?? "Named.");
    announceRenames(names.map((n) => ({ part: byId.get(n.id)!, to: n.name })));
    router.refresh();
  };

  const suggest = async () => {
    if (state.ids.length && !(await askConfirm({ title: "Replace the list with a suggestion?", body: "Suggest sorts the system's made parts into groups from how they sit in the 3D model. What's in the panel now is replaced.", confirm: "Suggest" }))) return;
    // Made parts only; bought ones (COTS) join only when picked by hand (Harel, 2026-12-19).
    const candidates = parts.filter((p) => !p.isManual && !p.spareOf && p.classification !== "cots" && !p.removedFromCadAt);
    if (!candidates.length) return toast("No made parts to sort.", true);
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
    const seen = new Set(graph.copies.filter((c) => c.made).map((c) => c.part));
    const missing = candidates.filter((p) => !seen.has(p.id));
    const grouped = suggestDraft(graph);
    // A prototype has no groups: one list, in the order the groups put the parts (near ones together).
    const next = proto ? { loose: [...grouped.loose, ...grouped.groups.flatMap((g) => [...g.parts, ...g.subs.flatMap((s) => s.parts)])], groups: [] } : grouped;
    // Parts the 3D model doesn't have go at the end, to place by hand.
    setDraft({ ...next, loose: [...next.loose, ...missing.map((p) => p.id)] });
    setLetters({});
    setNums({});
    setActive(LOOSE);
    state.setFocus(null);
    if (proto) return toast(`Numbered ${next.loose.length} parts by where they sit${missing.length ? `; ${missing.length} not in the 3D model are at the end` : ""}. Drag to fix.`);
    toast(`Suggested ${next.groups.length || 1} group${next.groups.length === 1 ? "" : "s"}${missing.length ? `; ${missing.length} part${missing.length === 1 ? "" : "s"} not in the 3D model are at the top` : ""}. Drag to fix.`);
  };

  // Where a drag would land, from what's under the pointer.
  const targetAt = (what: Dragged, x: number, y: number): Target | null => {
    const under = document.elementFromPoint(x, y);
    if (!under || !listRef.current?.contains(under)) return null;
    if (what.kind === "part") {
      const card = under.closest<HTMLElement>("[data-name-card]");
      if (card) {
        const r = card.getBoundingClientRect();
        return { key: card.dataset.key!, index: Number(card.dataset.index) + (x > r.left + r.width / 2 ? 1 : 0) };
      }
      const section = under.closest<HTMLElement>("[data-name-section]");
      return section ? { key: section.dataset.key!, index: partsOf(draft, section.dataset.key!).length } : null;
    }
    if (what.kind === "group") {
      const g = under.closest<HTMLElement>("[data-name-group]");
      if (g) {
        const r = g.getBoundingClientRect();
        return { group: Number(g.dataset.gi) + (y > r.top + Math.min(r.height / 2, 24) ? 1 : 0) };
      }
      return under.closest("[data-name-loose]") ? { group: 0 } : null;
    }
    const sub = under.closest<HTMLElement>("[data-name-sub]");
    if (sub) {
      const r = sub.getBoundingClientRect();
      return { groupId: sub.dataset.group!, index: Number(sub.dataset.si) + (y > r.top + Math.min(r.height / 2, 24) ? 1 : 0) };
    }
    const g = under.closest<HTMLElement>("[data-name-group]");
    return g ? { groupId: g.dataset.id!, index: draft.groups.find((x) => x.id === g.dataset.id)?.subs.length ?? 0 } : null;
  };

  // A press on a card or a section head: a mouse drags once it moves, a finger once it holds still.
  const press = (what: Dragged) => (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest("input, button, select, textarea")) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const touch = e.pointerType === "touch";
    // What moves with the pointer: the card, or the whole section (its head's block).
    const source = what.kind === "part" ? e.currentTarget : e.currentTarget.parentElement;
    moved.current = false;
    let started = false;
    let px = x0;
    let py = y0;
    let ghost: Ghost | null = null;
    const begin = () => {
      started = true;
      moved.current = true;
      if (source instanceof HTMLElement) ghost = liftGhost(source, x0, y0);
      ghost?.move(px, py);
      dragRef.current = { what, to: null };
      setDrag(dragRef.current);
      if (touch) navigator.vibrate?.(15);
    };
    const hold = touch ? window.setTimeout(begin, HOLD_MS) : 0;
    const move = (ev: PointerEvent) => {
      px = ev.clientX;
      py = ev.clientY;
      if (!started) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < MOVE_PX) return;
        if (touch) return end(); // moved before the hold: it's a scroll
        begin();
      }
      ghost?.move(px, py);
      const list = listRef.current;
      if (list) {
        const r = list.getBoundingClientRect();
        if (ev.clientY < r.top + 28) list.scrollBy(0, -10);
        else if (ev.clientY > r.bottom - 28) list.scrollBy(0, 10);
      }
      dragRef.current = { what, to: targetAt(what, ev.clientX, ev.clientY) };
      setDrag(dragRef.current);
    };
    const end = (drop?: boolean) => {
      window.clearTimeout(hold);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      ghost?.remove();
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!drop || !d?.to) return;
      const to = d.to;
      if (d.what.kind === "part" && "key" in to) setDraft((x) => insertParts(x, to.key, [d.what.id], to.index));
      else if (d.what.kind === "group" && "group" in to) setDraft((x) => moveGroup(x, d.what.id, to.group));
      else if (d.what.kind === "sub" && "groupId" in to) setDraft((x) => moveSub(x, d.what.id, to.groupId, to.index));
    };
    const up = () => end(started);
    const cancel = () => end(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };
  // Once a finger has picked something up, the list mustn't scroll under it. Registered up front
  // (not passive), so the browser lets it cancel the touch's scrolling.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const stop = (e: TouchEvent) => {
      if (dragRef.current) e.preventDefault();
    };
    list.addEventListener("touchmove", stop, { passive: false });
    return () => list.removeEventListener("touchmove", stop);
  }, []);

  const partTo = drag?.what.kind === "part" && drag.to && "key" in drag.to ? drag.to : null;
  const groupTo = drag?.what.kind === "group" && drag.to && "group" in drag.to ? drag.to.group : null;
  const subTo = drag?.what.kind === "sub" && drag.to && "groupId" in drag.to ? drag.to : null;

  const card = (id: string, key: SectionKey, index: number, count: number) => {
    const part = byId.get(id);
    if (!part) return null;
    const c = codeOf.get(id)!;
    const lit = !!state.focus && "part" in state.focus && state.focus.part === id;
    const original = originalName(part, proto);
    const text = texts[id];
    const before = partTo?.key === key && partTo.index === index;
    const after = partTo?.key === key && partTo.index === count && index === count - 1;
    const field = "h-6 rounded border border-line bg-surface text-center font-mono text-[0.6875rem] font-semibold tabular-nums focus:border-accent focus:outline-none pointer-coarse:h-7";
    return (
      <div
        key={id}
        data-name-card=""
        data-key={key}
        data-index={index}
        onPointerDown={press({ kind: "part", id })}
        onClick={(e) => {
          if (moved.current || (e.target as Element).closest("input, button")) return;
          state.setFocus(lit ? null : { part: id });
        }}
        title={partTitle(part)}
        className={`relative flex min-w-0 cursor-grab flex-col gap-1 rounded-md border bg-raised p-1 active:cursor-grabbing ${c.clash ? "border-rose-500" : lit ? "border-orange-500 ring-1 ring-orange-500" : "border-line"} ${drag?.what.id === id ? "opacity-40" : ""} ${
          before ? "shadow-[-3px_0_0_0_var(--color-accent)]" : after ? "shadow-[3px_0_0_0_var(--color-accent)]" : ""
        }`}
      >
        {/* The name on top: its section, then the number and the letter, both typed over. */}
        <div className="flex min-w-0 items-center gap-0.5 font-mono text-[0.6875rem] tabular-nums">
          <span className="text-subtle">{c.section}-</span>
          <NumberInput
            n={c.n}
            onChange={(v) => setNums((all) => (v > 0 ? { ...all, [id]: v } : without(all, id)))}
            title={c.typed ? "Typed: clear it to number by place" : "By place: type to set it"}
            className={`${field} w-7 ${c.typed ? "text-accent" : ""} ${c.clash ? "border-rose-500 text-rose-500" : ""}`}
          />
          {/* Prototype codes have no letter (Harel, 2026-12-20). */}
          {!proto && (
            <input
              aria-label="Version letter"
              value={c.letter}
              maxLength={2}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setLetters((l) => ({ ...l, [id]: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") }))}
              className={`${field} w-6 uppercase`}
            />
          )}
        </div>
        <div className="relative flex h-14 items-center justify-center overflow-hidden rounded bg-white/90">
          {part.thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed R2 links, unoptimized images
            <img src={part.thumbUrl} alt="" draggable={false} className="h-full w-full object-contain" />
          ) : (
            <span className="px-1 text-center text-[0.625rem] leading-tight text-slate-500">No picture</span>
          )}
          <button
            type="button"
            aria-label={`Take ${partTitle(part)} out`}
            onClick={() => state.drop([id])}
            className="absolute top-0.5 right-0.5 flex h-6 w-6 items-center justify-center rounded bg-surface/80 text-subtle hover:text-rose-500 active:scale-[0.98] pointer-coarse:h-7 pointer-coarse:w-7"
          >
            <Icon name="close" className="h-3 w-3" />
          </button>
        </div>
        {/* Words after the code: the part's old name a tap away, then free to edit (Harel, 2026-12-19). */}
        {text === undefined && original ? (
          <button
            type="button"
            onClick={() => setTexts((t) => ({ ...t, [id]: original }))}
            title={`Add "${original}" to the name`}
            className="flex h-6 min-w-0 items-center gap-0.5 rounded border border-dashed border-line-strong px-1 text-left text-[0.6875rem] text-muted hover:border-accent hover:text-fg active:scale-[0.98] pointer-coarse:h-7"
          >
            <span className="shrink-0 text-subtle">+</span>
            <span dir="auto" className="truncate">
              {original}
            </span>
          </button>
        ) : (
          <input
            aria-label="Text after the code"
            dir="auto"
            value={text ?? ""}
            placeholder="+ text"
            onChange={(e) => setTexts((t) => ({ ...t, [id]: e.target.value }))}
            onBlur={(e) => !e.target.value.trim() && setTexts((all) => without(all, id))}
            className="h-6 min-w-0 rounded border border-line bg-surface px-1 text-[0.6875rem] focus:border-accent focus:outline-none pointer-coarse:h-7"
          />
        )}
      </div>
    );
  };

  const grid = (key: SectionKey) => {
    const list = partsOf(draft, key);
    const empty = !list.length;
    return (
      <div data-name-section="" data-key={key} className={`grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-1.5 p-1.5 ${empty && partTo?.key === key ? "rounded ring-2 ring-inset ring-accent" : ""}`}>
        {list.map((id, i) => card(id, key, i, list.length))}
        {empty && <p className="col-span-full py-1.5 text-center text-[0.6875rem] text-subtle">{active === key ? "Tap parts to add them here" : "Empty"}</p>}
      </div>
    );
  };

  const head = (key: SectionKey, code: string, count: number, actions: React.ReactNode, dragged?: Dragged) => {
    const on = active === key;
    const lit = !!state.focus && "section" in state.focus && state.focus.section === key;
    return (
      <div
        onPointerDown={dragged ? press(dragged) : undefined}
        onClick={() => {
          if (moved.current) return;
          setActive(key);
          state.setFocus(lit ? null : { section: key });
        }}
        className={`flex h-9 items-center gap-1.5 border-l-[3px] pr-2 pl-1.5 text-sm ${dragged ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"} ${on ? "border-accent bg-accent/10" : "border-transparent bg-raised/60 hover:bg-raised"}`}
        title={on ? "Picked parts go here" : "Tap to pick parts into this section"}
      >
        {dragged && <span className="text-xs text-subtle">⠿</span>}
        <span className={`font-mono text-xs font-semibold tabular-nums ${lit ? "rounded bg-orange-500 px-1 text-white" : ""}`}>{code}</span>
        <span className="min-w-0 flex-1 truncate text-[0.6875rem] text-subtle tabular-nums">
          {count} part{count === 1 ? "" : "s"}
        </span>
        {actions}
      </div>
    );
  };

  const smallBtn = "flex h-7 shrink-0 items-center justify-center rounded px-1.5 text-xs text-subtle hover:bg-surface hover:text-fg active:scale-[0.98] pointer-coarse:h-8";
  const line = (on: boolean, side: "top" | "bottom") => (on ? (side === "top" ? "shadow-[inset_0_3px_0_0_var(--color-accent)]" : "shadow-[inset_0_-3px_0_0_var(--color-accent)]") : "");
  const groups = draft.groups.slice(0, MAX_GROUPS);
  const sections = (
    <>
      <div data-name-loose="" className={line(groupTo === 0, "top")}>
        {head(LOOSE, proto ? token || "?" : `${sys}00`, draft.loose.length, null)}
        {grid(LOOSE)}
      </div>
      {groups.map((g, gi) => {
        const gk = `g:${g.id}`;
        const total = g.parts.length + g.subs.reduce((n, s) => n + s.parts.length, 0);
        const subs = g.subs.slice(0, MAX_GROUPS);
        return (
          <div
            key={g.id}
            data-name-group=""
            data-gi={gi}
            data-id={g.id}
            className={`border-t border-line ${drag?.what.id === g.id ? "opacity-40" : ""} ${line(groupTo === gi, "top")} ${line(groupTo === groups.length && gi === groups.length - 1, "bottom")}`}
          >
            {head(
              gk,
              `${sys}${gi + 1}0`,
              total,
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
              { kind: "group", id: g.id },
            )}
            {grid(gk)}
            {subs.map((s, si) => {
              const sk = `s:${s.id}`;
              return (
                <div
                  key={s.id}
                  data-name-sub=""
                  data-si={si}
                  data-group={g.id}
                  className={`ml-3 border-l border-line ${drag?.what.id === s.id ? "opacity-40" : ""} ${line(subTo?.groupId === g.id && subTo.index === si, "top")} ${line(subTo?.groupId === g.id && subTo.index === subs.length && si === subs.length - 1, "bottom")}`}
                >
                  {head(
                    sk,
                    `${sys}${gi + 1}${si + 1}`,
                    s.parts.length,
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
                    { kind: "sub", id: s.id },
                  )}
                  {grid(sk)}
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
      // Not a box-select start: dragging a card here moves the card (Harel, 2026-12-19).
      data-no-box=""
      // Beside the Robots column when it's docked (--shell-right), never under it.
      className={`fixed z-30 flex flex-col border-line-strong bg-surface shadow-2xl ${
        phone ? "inset-x-0 bottom-0 max-h-[55vh] rounded-t-xl border-t" : "right-[var(--shell-right,0px)] bottom-0 top-[var(--topbar-h)] w-[24rem] border-l"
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
          title={changes.length ? `Rename ${changes.length} part${changes.length === 1 ? "" : "s"} in OrbitParts` : "Every part already has this name"}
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
        {proto ? (
          <div className="truncate font-mono text-sm tabular-nums" title={`The code uses the prototype's name, "${setup.systemName}", without spaces`}>
            <span className="text-subtle">1690-{yy}-</span>
            <span className="font-semibold">{token || "?"}</span>
            <span className="text-subtle">-nn</span>
          </div>
        ) : (
          <div className="font-mono text-sm tabular-nums" title={`The system's number comes from its name, "${setup.systemName}"`}>
            <span className="text-subtle">1690-{yy}-</span>
            <span className="font-semibold">{sys}</span>
            <span className="text-subtle">xx-nnA</span>
          </div>
        )}
        {!proto && !number && <p className="text-xs text-rose-500">Name this system by its number (300, 200…) to number its parts.</p>}
        <div className="flex gap-2">
          <button type="button" className="btn h-8 flex-1 justify-center text-xs" onClick={suggest} disabled={!!busy}>
            <Icon name="spark" className="h-3.5 w-3.5" />
            {busy === "suggest" ? (suggestNote ?? "Suggesting…") : "Suggest"}
          </button>
          {!proto && (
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
          )}
        </div>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto pb-1 select-none">
        {sections}
        <p className="px-3 py-3 text-xs text-subtle">
          {state.ids.length
            ? proto
              ? "Tap parts on the page or in the 3D view to add them. Drag a part to move it."
              : "Tap parts on the page or in the 3D view to add them to the highlighted section. Drag a part or a group's head to move it."
            : "Tap parts on the page or in the 3D view, in order, or press Suggest."}
        </p>
      </div>
      <div className="shrink-0 space-y-1.5 border-t border-line px-3 py-2">
        {(changes.length > 0 || clashes > 0) && (
          <p className={`text-xs tabular-nums ${clashes ? "text-rose-500" : "text-muted"}`}>
            {clashes ? `${clashes} parts share a number.` : `✓ renames ${changes.length} part${changes.length === 1 ? "" : "s"} in OrbitParts.`}
          </p>
        )}
        <RenameInOnshape parts={waiting} label />
      </div>
    </aside>
  );
}

// A part's number, typed over: what's typed shows as typed ("0", "05") until the box is left, then
// as two digits. Cleared, the part numbers by its place again.
function NumberInput({ n, onChange, title, className }: { n: number; onChange: (n: number) => void; title: string; className: string }) {
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <input
      aria-label="Number"
      inputMode="numeric"
      value={typing ?? String(n).padStart(2, "0")}
      title={title}
      onFocus={(e) => {
        setTyping(e.target.value);
        e.target.select();
      }}
      onChange={(e) => {
        const v = e.target.value.replace(/\D/g, "").slice(0, 3);
        setTyping(v);
        onChange(Number(v));
      }}
      onBlur={() => setTyping(null)}
      className={className}
    />
  );
}

// The copy of a card or a section that follows the pointer while it's dragged, held at the spot it
// was grabbed by, like dragging anywhere else (Harel, 2026-12-19). The original stays in place,
// faded, and the accent line shows where it lands.
type Ghost = { move: (x: number, y: number) => void; remove: () => void };
function liftGhost(source: HTMLElement, grabX: number, grabY: number): Ghost {
  const r = source.getBoundingClientRect();
  const dx = grabX - r.left;
  const dy = grabY - r.top;
  const copy = source.cloneNode(true) as HTMLElement;
  // Not a drop target itself (elementFromPoint looks through it) and never a box-select start.
  for (const el of [copy, ...copy.querySelectorAll<HTMLElement>("[data-name-card],[data-name-section],[data-name-group],[data-name-sub],[data-name-loose]")]) {
    for (const a of ["data-name-card", "data-name-section", "data-name-group", "data-name-sub", "data-name-loose"]) el.removeAttribute(a);
  }
  Object.assign(copy.style, {
    position: "fixed",
    left: "0",
    top: "0",
    width: `${r.width}px`,
    maxHeight: "14rem",
    overflow: "hidden",
    margin: "0",
    zIndex: "60",
    pointerEvents: "none",
    opacity: "0.92",
    boxShadow: "0 12px 28px rgb(0 0 0 / 0.45)",
    borderRadius: "0.375rem",
    background: "var(--color-surface)",
    cursor: "grabbing",
    willChange: "transform",
  });
  copy.setAttribute("aria-hidden", "true");
  // Inside the panel, so its colours and fonts are the panel's.
  (source.closest("aside") ?? document.body).appendChild(copy);
  return {
    move: (x, y) => {
      copy.style.transform = `translate(${x - dx}px, ${y - dy}px) rotate(1.5deg)`;
    },
    remove: () => copy.remove(),
  };
}
