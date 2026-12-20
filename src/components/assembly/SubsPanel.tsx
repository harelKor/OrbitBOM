"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { saveAssemblySubs } from "@/app/(app)/robots/[robotId]/assembly/actions";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { useBoxSelect } from "@/components/ui/useBoxSelect";
import { askConfirm } from "@/components/ui/useConfirm";
import { nextCode, subColor } from "@/lib/assembly/groups";
import type { Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyPart } from "@/lib/data/assembly";
import { safeAction } from "@/lib/safeAction";
import { LOOSE } from "./colors";
import { Thumb } from "./PartSearch";

// A system's sub-assemblies, made by the team (Harel, 2026-12-20; no longer from part numbers).
// The panel edits a draft: + New, rename, reorder, delete, and parts put in by tapping a
// sub-assembly and then tapping or box-selecting parts in the 3D above, by selecting part cards
// (tap or box) and Move to, or by dragging cards between sub-assemblies. Save sends it all at once.
export type SubsDraft = { subs: { code: string; name: string; isNew: boolean }[]; of: Record<string, string> };
export type SubsEditor = {
  systemId: string;
  draft: SubsDraft;
  setDraft: (fn: (d: SubsDraft) => SubsDraft) => void;
  active: string; // the sub-assembly 3D taps put parts into ("": none, back to the system)
  setActive: (code: string) => void;
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
};

export function draftOf(book: Book, systemId: string): SubsDraft {
  const sys = book.systems.find((s) => s.id === systemId);
  const of: Record<string, string> = {};
  for (const x of sys?.subs ?? []) for (const k of x.keys) of[k] = x.code;
  return { subs: (sys?.subs ?? []).map((x) => ({ code: x.code, name: x.name, isNew: false })), of };
}

// Parts into a sub-assembly ("" = into none).
export function moveInto(d: SubsDraft, keys: Iterable<string>, code: string): SubsDraft {
  const of = { ...d.of };
  for (const k of keys) {
    if (code) of[k] = code;
    else delete of[k];
  }
  return { ...d, of };
}

const HOLD_MS = 300; // a finger holds a card this long to pick it up; a quick swipe scrolls
const MOVE_PX = 6; // a mouse moves this far before a press becomes a drag

export function SubsPanel({ robotId, book, data, editor, onClose }: { robotId: string; book: Book; data: AssemblyData; editor: SubsEditor; onClose: () => void }) {
  const { systemId, draft, setDraft, active, setActive, selected, setSelected } = editor;
  const sys = book.systems.find((s) => s.id === systemId)!;
  const [busy, setBusy] = useState(false);
  // One card per part key (a key is one part of the system).
  const parts = useMemo(() => {
    const m = new Map<string, AssemblyPart>();
    for (const p of data.parts) if (p.systemId === systemId && !m.has(p.key)) m.set(p.key, p);
    return [...m.values()].sort((a, b) => Number(a.cots) - Number(b.cots) || a.name.localeCompare(b.name));
  }, [data.parts, systemId]);
  const inSection = (code: string) => parts.filter((p) => (draft.of[p.key] ?? "") === code);
  const codes = new Set(draft.subs.map((x) => x.code));
  const before = book.systems.find((s) => s.id === systemId)?.subs ?? [];
  // Steps a sub-assembly takes with it when it's deleted: its own and the steps that open it.
  const stepsOf = (code: string) => book.steps({ systemId, sub: code }).length + book.steps({ systemId, sub: null }).filter((s) => s.kind === "sub" && s.subRef === code).length;

  const [focus, setFocus] = useState<string | null>(null);
  const add = () => {
    const code = nextCode([...draft.subs.map((x) => x.code), ...before.map((x) => x.code)]);
    setDraft((d) => ({ ...d, subs: [...d.subs, { code, name: `Sub-assembly ${d.subs.length + 1}`, isNew: true }] }));
    setActive(code);
    setFocus(code);
  };
  const rename = (code: string, name: string) => setDraft((d) => ({ ...d, subs: d.subs.map((x) => (x.code === code ? { ...x, name } : x)) }));
  const shift = (code: string, by: number) =>
    setDraft((d) => {
      const i = d.subs.findIndex((x) => x.code === code);
      const j = i + by;
      if (i < 0 || j < 0 || j >= d.subs.length) return d;
      const subs = [...d.subs];
      [subs[i], subs[j]] = [subs[j], subs[i]];
      return { ...d, subs };
    });
  const remove = async (code: string) => {
    const x = draft.subs.find((s) => s.code === code);
    if (!x) return;
    const n = x.isNew ? 0 : stepsOf(code);
    // Harel, 2026-12-20: deleting one with steps asks first, saying how many go with it.
    if (n && !(await askConfirm({ title: `Delete ${x.name}?`, body: `Its ${n} step${n === 1 ? "" : "s"} ${n === 1 ? "is" : "are"} deleted with it when you save. Its parts go back to the system.`, confirm: "Delete", danger: true }))) return;
    setDraft((d) => ({ subs: d.subs.filter((s) => s.code !== code), of: Object.fromEntries(Object.entries(d.of).filter(([, c]) => c !== code)) }));
    if (active === code) setActive("");
  };
  const moveSelected = (code: string) => {
    setDraft((d) => moveInto(d, selected, code));
    setSelected(new Set());
  };

  const save = async () => {
    if (draft.subs.some((x) => !x.name.trim())) return toast("Give every sub-assembly a name.", true);
    setBusy(true);
    const r = await safeAction(() => saveAssemblySubs(robotId, systemId, { subs: draft.subs.map((x) => ({ code: x.code, name: x.name.trim(), isNew: x.isNew })), parts: draft.of }));
    setBusy(false);
    if (r.error) return toast(r.error, true);
    toast(r.deletedSteps ? `Saved. ${r.deletedSteps} step${r.deletedSteps === 1 ? "" : "s"} deleted.` : "Sub-assemblies saved.");
    // The action's reply already carries the page drawn again (it revalidates).
    onClose();
  };

  // Box select over the cards (long press then drag, or a mouse drag from an empty spot).
  const boxArea = useBoxSelect({
    enabled: true,
    selector: "[data-box-key]",
    keyOf: (el) => el.dataset.boxKey ?? null,
    onBox: (keys) => setSelected(new Set([...selected, ...keys])),
  });

  // Dragging cards between sections: a mouse once it moves, a finger once it holds still.
  const [drag, setDrag] = useState<{ keys: string[]; over: string | null } | null>(null);
  const dragRef = useRef(drag);
  const moved = useRef(false);
  const press = (key: string) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const touch = e.pointerType === "touch";
    const source = e.currentTarget;
    moved.current = false;
    let started = false;
    let ghost: HTMLElement | null = null;
    const keys = selected.has(key) ? [...selected] : [key];
    const place = (x: number, y: number) => ghost && (ghost.style.transform = `translate(${x + 8}px, ${y + 8}px)`);
    const begin = (x: number, y: number) => {
      started = true;
      moved.current = true;
      ghost = source.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("data-box-key");
      Object.assign(ghost.style, { position: "fixed", left: "0", top: "0", width: `${source.offsetWidth}px`, zIndex: "60", pointerEvents: "none", opacity: "0.9", boxShadow: "0 12px 28px rgb(0 0 0 / 0.4)" });
      document.body.appendChild(ghost);
      place(x, y);
      dragRef.current = { keys, over: null };
      setDrag(dragRef.current);
      if (touch) navigator.vibrate?.(15);
    };
    let px = x0;
    let py = y0;
    const hold = touch ? window.setTimeout(() => begin(px, py), HOLD_MS) : 0;
    const move = (ev: PointerEvent) => {
      px = ev.clientX;
      py = ev.clientY;
      if (!started) {
        if (Math.hypot(px - x0, py - y0) < MOVE_PX) return;
        if (touch) return end(false); // moved before the hold: it's a scroll
        begin(px, py);
      }
      place(px, py);
      const over = document.elementFromPoint(px, py)?.closest<HTMLElement>("[data-sub-section]")?.dataset.code ?? null;
      dragRef.current = { keys, over };
      setDrag(dragRef.current);
    };
    const end = (drop: boolean) => {
      window.clearTimeout(hold);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      ghost?.remove();
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (drop && d && d.over !== null) {
        const to = d.over;
        setDraft((x) => moveInto(x, d.keys, to));
        setSelected(new Set());
      }
    };
    const up = () => end(started);
    const cancel = () => end(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };
  // Once a finger has picked a card up, the page mustn't scroll under it.
  useEffect(() => {
    const stop = (e: TouchEvent) => {
      if (dragRef.current) e.preventDefault();
    };
    window.addEventListener("touchmove", stop, { passive: false });
    return () => window.removeEventListener("touchmove", stop);
  }, []);

  const card = (p: AssemblyPart) => {
    const on = selected.has(p.key);
    return (
      <button
        key={p.key}
        type="button"
        data-box-key={p.key}
        data-no-box=""
        onPointerDown={press(p.key)}
        onClick={() => {
          if (moved.current) return;
          const next = new Set(selected);
          if (on) next.delete(p.key);
          else next.add(p.key);
          setSelected(next);
        }}
        title={p.name}
        className={`press flex min-w-0 touch-manipulation items-center gap-1.5 rounded-md border p-1 text-left text-xs select-none pointer-coarse:min-h-11 ${on ? "border-accent bg-accent/15 ring-1 ring-accent" : "border-line bg-raised hover:border-line-strong"} ${drag?.keys.includes(p.key) ? "opacity-40" : ""}`}
      >
        <Thumb url={p.thumbUrl} small />
        <span className="line-clamp-2 min-w-0 flex-1 leading-tight break-words">{p.name}</span>
        {p.cots && <span className="shrink-0 rounded bg-amber-500/15 px-1 text-[0.5625rem] font-bold text-amber-600">COTS</span>}
      </button>
    );
  };

  const section = (code: string, head: React.ReactNode) => {
    const list = inSection(code);
    const on = active === code;
    const over = drag?.over === code;
    return (
      <section key={code || "loose"} data-sub-section="" data-code={code} className={`overflow-hidden rounded-lg border bg-surface ${over ? "border-accent ring-2 ring-accent" : on ? "border-accent" : "border-line"}`}>
        <div
          onClick={(e) => !(e.target as Element).closest("input, button") && setActive(code)}
          className={`flex min-h-11 cursor-pointer items-center gap-2 border-l-4 px-2 py-1.5 ${on ? "bg-accent/10" : "bg-raised/50 hover:bg-raised"}`}
          style={{ borderLeftColor: code ? subColor(code) : LOOSE }}
          title={on ? "Parts you tap in the 3D go here" : "Tap to put parts tapped in the 3D here"}
        >
          {head}
          <span className="shrink-0 text-xs text-subtle tabular-nums">
            {list.length} part{list.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-1.5 p-2">
          {list.map(card)}
          {!list.length && <p className="col-span-full py-2 text-center text-xs text-subtle">{on ? "Tap parts in the 3D above, or drag cards here." : "Empty"}</p>}
        </div>
      </section>
    );
  };

  const smallBtn = "btn h-8 w-8 shrink-0 justify-center px-0 text-sm pointer-coarse:h-10 pointer-coarse:w-10";
  return (
    <main ref={boxArea} className="min-w-0 space-y-3 pb-20">
      <header className="flex flex-wrap items-center gap-2">
        <Icon name="layers" className="h-5 w-5 text-fg-2" />
        <h1 className="display min-w-0 truncate text-2xl text-accent">Sub-assemblies</h1>
        <span className="text-sm text-muted">of {sys.name}</span>
        <span className="flex-1" />
        <button className="btn h-9 px-3 text-sm" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="btn-primary h-9 px-4 text-sm" onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
      </header>
      <p className="text-xs text-subtle">
        Tap a sub-assembly, then tap or box-select parts in the 3D above to put them in it. Or tap cards to select them and use Move to, or drag a card to another sub-assembly.
      </p>
      {section(
        "",
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
          Not in a sub-assembly <span className="font-normal text-subtle">· the system&apos;s own steps</span>
        </span>,
      )}
      {draft.subs.map((x, i) =>
        section(
          x.code,
          <>
            <input
              value={x.name}
              onChange={(e) => rename(x.code, e.target.value)}
              onFocus={(e) => {
                setActive(x.code);
                e.target.select();
              }}
              ref={(el) => {
                if (el && focus === x.code) {
                  el.focus();
                  setFocus(null);
                }
              }}
              maxLength={80}
              dir="auto"
              aria-label="Sub-assembly name"
              className="input h-8 min-w-0 flex-1 text-sm font-semibold pointer-coarse:h-10"
            />
            <button className={smallBtn} onClick={() => shift(x.code, -1)} disabled={i === 0} aria-label="Move up">
              ↑
            </button>
            <button className={smallBtn} onClick={() => shift(x.code, 1)} disabled={i === draft.subs.length - 1} aria-label="Move down">
              ↓
            </button>
            <button className={`${smallBtn} text-rose-600`} onClick={() => remove(x.code)} aria-label={`Delete ${x.name}`}>
              <Icon name="close" className="h-3.5 w-3.5" />
            </button>
          </>,
        ),
      )}
      <button className="btn h-10 w-full justify-center border-dashed" onClick={add}>
        + New sub-assembly
      </button>

      {selected.size > 0 && (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface/95 p-2 shadow-lg backdrop-blur">
          <span className="text-sm font-semibold tabular-nums">{selected.size} selected</span>
          <select
            className="input h-9 min-w-0 flex-1 text-sm pointer-coarse:h-10"
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === "+new") {
                const code = nextCode([...draft.subs.map((x) => x.code), ...before.map((x) => x.code)]);
                setDraft((d) => moveInto({ ...d, subs: [...d.subs, { code, name: `Sub-assembly ${d.subs.length + 1}`, isNew: true }] }, selected, code));
                setSelected(new Set());
                setActive(code);
                setFocus(code);
              } else if (v === "-" || codes.has(v)) moveSelected(v === "-" ? "" : v);
            }}
            aria-label="Move the selected parts to"
          >
            <option value="" disabled>
              Move to…
            </option>
            <option value="-">Not in a sub-assembly</option>
            {draft.subs.map((x) => (
              <option key={x.code} value={x.code}>
                {x.name || "Unnamed"}
              </option>
            ))}
            <option value="+new">+ New sub-assembly</option>
          </select>
          <button className="btn h-9 px-3 text-sm" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}
    </main>
  );
}
