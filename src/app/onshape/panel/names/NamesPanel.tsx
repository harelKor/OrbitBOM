"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { partPicture, partTitle, type CardPart } from "@/components/bom/types";
import { NAMING_GRAPH_EVENT, type NamingGraphDetail } from "@/components/dashboard/modelEvents";
import { confirmRename } from "@/components/naming/confirmRename";
import { RenameInOnshape } from "@/components/naming/RenameInOnshape";
import { partColors, sectionColor } from "@/components/naming/sectionColors";
import { TypedInput } from "@/components/naming/TypedInput";
import { originalName, useNamingDraft, type NamingSetup } from "@/components/naming/useNamingDraft";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { MAX_GROUPS, parseCode, placeDraft, prototypeToken, yearCode } from "@/lib/naming/code";
import { codesOf, draftFromGraph, moveToNumber, type Coded } from "@/lib/naming/codes";
import { addGroup, addSub, allIds, insertParts, LOOSE, partsOf, placeParts, removeParts, removeSection, type SectionKey } from "@/lib/naming/draft";
import { pickedOrder } from "@/lib/naming/onModel";
import { useBridge } from "../live/useBridge";
import { UNNAMED, useOnModel } from "./useOnModel";
import { rawName, useWriteNames, type Home } from "./useWriteNames";

// The Naming window inside Onshape (plan/part-naming.md, Harel 2027-01-01): the website's draft, codes, Suggest and
// Apply in a narrow list, with Onshape's own model coloured by section. A section's head is pressed, then its parts
// in Onshape: each takes the next number.

const without = <T,>(all: Record<string, T>, id: string): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const field = "h-8 rounded border border-line bg-surface text-xs focus:border-accent focus:outline-none pointer-coarse:h-9";

export function NamesPanel({ query, robotId, robotLabel, setup, home, parts }: { query: string; robotId: string; robotLabel: string; setup: NamingSetup; home: Home; parts: CardPart[] }) {
  const b = useBridge();
  const state = useNamingDraft(parts, setup, true);
  const { draft, number, letters, nums, texts } = state;
  const proto = !!setup.prototype;
  const token = prototypeToken(setup.systemName);
  const sys = number ?? "?";
  const byId = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  // The section being filled: parts pressed in Onshape go there. Null: a press only shows the part's row.
  const [filling, setFilling] = useState<SectionKey | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<SectionKey>>(new Set());
  const [focus, setFocus] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null); // what the last press in Onshape did
  const [find, setFind] = useState("");
  const [suggesting, setSuggesting] = useState<string | null>(null);

  // Every change of the draft can be undone here, as a press in Onshape is easily one too many.
  const [past, setPast] = useState<Pick<typeof state, "draft" | "nums" | "letters" | "texts">[]>([]);
  const change = (next: Partial<Pick<typeof state, "draft" | "nums" | "letters" | "texts">>) => {
    setPast((p) => [...p.slice(-29), { draft, nums, letters, texts }]);
    if (next.draft) state.setDraft(next.draft);
    if (next.nums) state.setNums(next.nums);
    if (next.letters) state.setLetters(next.letters);
    if (next.texts) state.setTexts(next.texts);
  };
  const undo = () => {
    const was = past.at(-1);
    if (!was) return;
    state.setDraft(was.draft);
    state.setNums(was.nums);
    state.setLetters(was.letters);
    state.setTexts(was.texts);
    setPast((p) => p.slice(0, -1));
    setSaid(null);
    if (filling && filling !== LOOSE && !was.draft.groups.some((g) => `g:${g.id}` === filling || g.subs.some((s) => `s:${s.id}` === filling))) setFilling(null);
  };

  const placed = useMemo(() => placeDraft(draft, nums), [draft, nums]);
  const codeOf = useMemo(() => codesOf(placed, { year: yearCode(setup.year), system: number, token: proto ? token : null }, { letters, texts }, (id) => byId.get(id)?.displayName ?? byId.get(id)?.onshapeName ?? null), [placed, letters, texts, byId, setup.year, number, proto, token]);
  const colors = useMemo(() => partColors(draft), [draft]);
  const active = useMemo(() => (filling ? partsOf(draft, filling) : null), [draft, filling]);
  const codes = useCallback((id: string) => ((c) => (c ? (proto ? String(c.n).padStart(2, "0") : `${c.section}-${String(c.n).padStart(2, "0")}`) : ""))(codeOf.get(id)), [codeOf, proto]);

  // Sections in order, with the codes the menus show.
  const sections = useMemo(() => {
    const out: { key: SectionKey; code: string; color: string; group: string | null; sub: boolean }[] = [{ key: LOOSE, code: proto ? token || "?" : `${sys}00`, color: sectionColor(null, null), group: null, sub: false }];
    draft.groups.slice(0, MAX_GROUPS).forEach((g, gi) => {
      out.push({ key: `g:${g.id}`, code: `${sys}${gi + 1}0`, color: sectionColor(gi, null), group: g.id, sub: false });
      g.subs.slice(0, MAX_GROUPS).forEach((s, si) => out.push({ key: `s:${s.id}`, code: `${sys}${gi + 1}${si + 1}`, color: sectionColor(gi, si), group: g.id, sub: true }));
    });
    return out;
  }, [draft, proto, token, sys]);
  const sectionOf = (id: string) => sections.find((s) => partsOf(draft, s.key).includes(id));
  const codeOfSection = (key: SectionKey) => sections.find((s) => s.key === key)?.code ?? "";

  const reveal = (id: string) => {
    setFocus(id);
    const at = sectionOf(id);
    if (at) setFolded((f) => (f.has(at.key) ? new Set([...f].filter((k) => k !== at.key)) : f));
    else setFind("");
  };
  useEffect(() => {
    if (focus) document.getElementById(`name-${focus}`)?.scrollIntoView({ block: "nearest" });
  }, [focus]);

  const join = (key: SectionKey, ids: string[]) => change({ draft: insertParts(draft, key, ids), nums: Object.fromEntries(Object.entries(nums).filter(([id]) => !ids.includes(id))) });
  const onPicked = (ids: string[], { unknown, full }: { unknown: number; full: boolean }): boolean => {
    if (suggesting || writing.running) return false; // the list is about to change
    const missing = unknown ? `${plural(unknown, "part")} not in the BOM yet: Update BOM first. ` : "";
    if (!ids.length) {
      setSaid(missing || null);
      return false;
    }
    if (!filling) {
      if (ids.length === 1) reveal(ids[0]);
      setSaid(ids.length > 1 ? "Press a section first, then box its parts." : missing || null);
      return false;
    }
    const inside = new Set(partsOf(draft, filling));
    // One press takes any part; a box leaves out the bought ones it caught, as Suggest does.
    const boxed = ids.length > 1;
    const wanted = ids.filter((id) => !inside.has(id) && (!boxed || byId.get(id)?.classification !== "cots"));
    const left = boxed ? ids.filter((id) => byId.get(id)?.classification === "cots").length : 0;
    const code = codeOfSection(filling);
    if (!wanted.length) {
      reveal(ids[0]);
      setSaid(boxed ? `Nothing new for ${code} in that box.` : `Already in ${code}. × takes it out.`);
      return true;
    }
    const moved = wanted.filter((id) => sectionOf(id));
    join(filling, pickedOrder(wanted, (id) => ((x) => (x ? { c: x.c, size: x.half } : null))(onModel.boxOf(id))));
    setFocus(null);
    setSaid(`${missing}${plural(wanted.length, "part")} joined ${code}${moved.length ? `, ${moved.length} from another section` : ""}${left ? `. ${plural(left, "bought part")} left out` : ""}.${full ? " Boxed more? Box the rest again." : ""}`);
    return true;
  };
  const onModel = useOnModel(b, { robotId, systemId: setup.systemId, parts, colors, active, codes, focus, onPicked });
  const writing = useWriteNames(b, { systemId: setup.systemId, parts, home, match: onModel.match, renamed: state.renamed });
  const busy = !!writing.running || !!suggesting;

  const pressRow = (id: string) => {
    if (focus === id) return setFocus(null);
    setFocus(id);
    void onModel.show(id).catch((e) => toast(e instanceof Error ? e.message : "Onshape couldn't pick it.", true));
  };

  const changes = placed.filter((p) => ((part) => part && rawName(part) !== codeOf.get(p.partId)!.name)(byId.get(p.partId)));
  const clashes = placed.filter((p) => codeOf.get(p.partId)!.clash).length;
  const noNumber = proto ? !token : !number;
  // Someone may have renamed a part since the draft began; a bought part's shown name is its item's, not its own.
  const fromOf = (id: string) => ((p) => (p && partTitle(p) !== rawName(p) ? rawName(p) : state.from?.[id]))(byId.get(id));

  const apply = async () => {
    if (!(await confirmRename(changes.map((p) => byId.get(p.partId)!)))) return;
    const now = await writing.apply(changes.map((p) => ({ id: p.partId, name: codeOf.get(p.partId)!.name, from: fromOf(p.partId) })));
    if (now) state.applied(now);
  };
  const renameOne = async (p: CardPart, name: string) => {
    const to = name.trim();
    if (!to || to === rawName(p) || !(await confirmRename([p]))) return;
    const now = await writing.apply([{ id: p.id, name: to, from: rawName(p) }]);
    if (!now) return;
    state.renamed(now);
    // A name with no code of its own leaves the numbering, or the next Apply would take it away again.
    if (!proto && !parseCode(to) && allIds(draft).includes(p.id)) change({ draft: removeParts(draft, [p.id]) });
  };
  const putBack = async () => {
    const n = new Set([...(writing.last?.names ?? []), ...(writing.last?.onshape ?? [])].map((x) => x.id)).size;
    if (await askConfirm({ title: `Put back ${plural(n, "name")}?`, body: "The parts get the names they had before the last Apply, in OrbitParts and in Onshape.", confirm: "Put back" })) await writing.putBack();
  };

  // Suggest's 3D data: the hook asks the page for it (as it asks the website's 3D view), and here it's read from
  // the kept model's files, only once Suggest is pressed.
  const wantsGraph = useRef(false);
  const { model } = onModel;
  useEffect(() => {
    const answer = (e: Event) => {
      const d = (e as CustomEvent<NamingGraphDetail>).detail;
      if (d.taken || !wantsGraph.current || !model) return;
      d.taken = true;
      const byKey = new Map(parts.flatMap((p) => (p.modelKey && !p.spareOf ? [[p.modelKey, { id: p.id, name: partTitle(p) }] as const] : [])));
      void Promise.all([import("@/components/naming/modelTools"), import("@/components/naming/graph")])
        .then(async ([m, g]) => {
          const tools = await m.modelTools(model, d.progress ?? (() => {}));
          return tools && g.namingGraph(tools, byKey, d.partIds, d.progress);
        })
        .catch(() => null)
        .then(d.resolve);
    };
    window.addEventListener(NAMING_GRAPH_EVENT, answer);
    return () => window.removeEventListener(NAMING_GRAPH_EVENT, answer);
  }, [model, parts]);
  const suggest = async () => {
    const wanted = parts.filter((p) => !p.isManual && !p.spareOf && p.classification !== "cots" && !p.removedFromCadAt).map((p) => p.id);
    if (!wanted.length) return toast("No made parts to sort.", true);
    if (state.ids.length && !(await askConfirm({ title: "Replace the list with a suggestion?", body: "Suggest sorts the system's made parts into groups from how they sit in the 3D model. What's in the list now is replaced.", confirm: "Suggest" }))) return;
    setSuggesting("Reading the 3D model");
    wantsGraph.current = true;
    const graph = await state.readGraph(setSuggesting);
    wantsGraph.current = false;
    setSuggesting(null);
    if (!graph) return toast("The 3D model couldn't be read. Try again.", true);
    const { draft: next, missing } = draftFromGraph(graph, wanted, proto);
    change({ draft: next, letters: {}, nums: {} });
    setFilling(null);
    setSaid(`Suggested ${proto ? plural(wanted.length, "number") : plural(next.groups.length || 1, "group")}${missing.length ? `; ${missing.length} not in our 3D model are last in ${codeOfSection(LOOSE)}` : ""}. Correct what's wrong.`);
  };

  // Dragging a row by its picture: onto a row it lands before it, onto a head at the section's end.
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const drop = (key: SectionKey, before: string | null) => {
    if (drag && drag !== before) {
      const rest = partsOf(draft, key).filter((id) => id !== drag);
      change({ draft: placeParts(draft, key, [drag], before ? rest.indexOf(before) : rest.length), nums: without(nums, drag) });
    }
    setDrag(null);
    setOver(null);
  };
  const dropOn = (key: SectionKey, before: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      setOver(before ?? key);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      drop(key, before);
    },
  });

  const details = (p: CardPart) => {
    const key = sectionOf(p.id)?.key;
    const m = onModel.match.get(p.id);
    return (
      <div className="space-y-2 px-2 pb-2 pl-12 text-xs">
        {m?.said && (
          <p className="text-warn">
            Onshape calls it <b translate="no">{m.said}</b>.
          </p>
        )}
        {onModel.known && !m && <p className="text-muted">It isn&apos;t in the tab that&apos;s open.</p>}
        <label className="flex items-center gap-2">
          <span className="text-muted">Section</span>
          <select className={`${field} px-1`} value={key ?? ""} disabled={busy} onChange={(e) => (e.target.value ? join(e.target.value, [p.id]) : change({ draft: removeParts(draft, [p.id]) }))}>
            <option value="">None</option>
            {sections.map((s) => (
              <option key={s.key} value={s.key}>
                {s.code}
              </option>
            ))}
          </select>
          {key && !proto && (
            <>
              <span className="ml-2 text-muted">Letter</span>
              <input
                aria-label="Version letter"
                value={codeOf.get(p.id)?.letter ?? ""}
                maxLength={2}
                onFocus={(e) => e.target.select()}
                onChange={(e) => state.setLetters((l) => ({ ...l, [p.id]: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") }))}
                className={`${field} w-9 text-center uppercase`}
              />
            </>
          )}
        </label>
        <OneName key={rawName(p)} name={rawName(p)} busy={busy} onRename={(name) => void renameOne(p, name)} />
      </div>
    );
  };
  const picture = (p: CardPart) => {
    const url = partPicture(p);
    return (
      <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded bg-white/90">
        {/* eslint-disable-next-line @next/next/no-img-element -- signed R2 links, unoptimized images */}
        {url ? <img src={url} alt="" draggable={false} className="h-full w-full object-contain" /> : <Icon name="cube" className="h-4 w-4 text-slate-400" />}
      </span>
    );
  };

  const row = (id: string, key: SectionKey, c: Coded) => {
    const p = byId.get(id);
    if (!p) return null;
    const words = texts[id];
    const original = originalName(p, proto);
    const now = rawName(p);
    return (
      <li key={id} id={`name-${id}`} {...dropOn(key, id)} className={`border-t border-line/60 ${over === id && drag !== id ? "shadow-[inset_0_2px_0_var(--color-accent)]" : ""} ${focus === id ? "bg-orange-500/10" : ""} ${drag === id ? "opacity-40" : ""}`}>
        <div className="flex items-center gap-1.5 px-2 py-1">
          <button
            type="button"
            draggable={!busy}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", id); // Firefox starts no drag without it
              setDrag(id);
            }}
            onDragEnd={() => {
              setDrag(null);
              setOver(null);
            }}
            onClick={() => pressRow(id)}
            aria-expanded={focus === id}
            title="Show it in Onshape. Drag to move it."
            className="shrink-0 cursor-grab active:scale-[0.98]"
          >
            {picture(p)}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 font-mono text-xs tabular-nums">
              {!proto && <span className="text-subtle">{c.section}-</span>}
              <TypedInput
                label="Number"
                value={String(c.n).padStart(2, "0")}
                max={3}
                title={c.typed ? "Typed: clear it to number by place" : "Type a number to move the part to that place"}
                onCommit={(v) => (Number(v) > 0 ? change(moveToNumber(draft, nums, id, key, Number(v))) : change({ nums: without(nums, id) }))}
                className={`${field} w-8 text-center font-semibold ${c.typed ? "text-accent" : ""} ${c.clash ? "border-rose-500 text-bad" : ""}`}
              />
              <span className="font-semibold">{c.letter}</span>
              {words === undefined && original ? (
                <button type="button" onClick={() => change({ texts: { ...texts, [id]: original } })} title={`Add "${original}" to the name`} className="h-8 min-w-0 flex-1 truncate rounded border border-dashed border-line-strong px-1.5 text-start font-sans text-muted hover:border-accent hover:text-fg active:scale-[0.98] pointer-coarse:h-9">
                  + <span dir="auto" translate="no">{original}</span>
                </button>
              ) : (
                <input
                  aria-label="Text after the code"
                  dir="auto"
                  value={words ?? ""}
                  placeholder="+ words"
                  onChange={(e) => state.setTexts((t) => ({ ...t, [id]: e.target.value }))}
                  onBlur={(e) => !e.target.value.trim() && state.setTexts((all) => without(all, id))}
                  className={`${field} min-w-0 flex-1 px-1.5 font-sans`}
                />
              )}
            </div>
            {now !== c.name && (
              <p className="truncate text-[0.6875rem] text-subtle">
                now <span translate="no" dir="auto">{now || "no name"}</span>
              </p>
            )}
          </div>
          <button type="button" aria-label={`Take ${now} out`} title="Take it out" disabled={busy} onClick={() => change({ draft: removeParts(draft, [id]), nums: without(nums, id) })} className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-subtle hover:bg-raised hover:text-rose-500 active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9">
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        </div>
        {focus === id && details(p)}
      </li>
    );
  };

  const others = parts.filter((p) => !p.removedFromCadAt && !p.isManual && !p.spareOf && !codeOf.has(p.id));
  const q = find.trim().toLowerCase();
  const shown = others.filter((p) => (q ? [partTitle(p), rawName(p)].some((t) => t.toLowerCase().includes(q)) : p.classification !== "cots" || p.id === focus));
  const bought = others.filter((p) => p.classification === "cots").length;
  const small = "flex h-8 shrink-0 items-center justify-center rounded px-2 text-xs text-muted hover:bg-surface hover:text-fg active:scale-[0.98] disabled:opacity-40 pointer-coarse:h-9";
  // Names OrbitParts has and Onshape doesn't, apart from those changing now and those the last run wrote or asks about below.
  const asked = new Set([...changes.map((p) => p.partId), ...(writing.result?.written ?? []), ...(writing.result?.other ?? []).map((w) => w.id), ...(writing.result?.failed ?? []).map((f) => f.want.id)]);
  const waiting = writing.waiting.filter((p) => !asked.has(p.id));
  const toWrite = waiting.filter((p) => writing.reach(p.id));
  const elsewhere = waiting.filter((p) => !writing.reach(p.id));
  const { result, running, last } = writing;

  // Over the panel's account line, which its first page has: the list needs the room.
  return (
    <div className="fixed inset-0 flex flex-col bg-ink text-sm">
      <header className="shrink-0 space-y-1.5 border-b border-line px-3 py-2">
        <div className="flex items-center gap-2">
          <Link href={`/onshape/panel?${query}`} aria-label="Back" className="flex h-8 items-center px-1 text-accent">
            ←
          </Link>
          <div className="min-w-0 flex-1 truncate">
            <b>Names</b>{" "}
            <span translate="no" dir="auto" className="text-muted">
              {robotLabel} · {setup.systemName}
            </span>
          </div>
          <button type="button" className={small} onClick={undo} disabled={!past.length || busy} aria-label="Undo" title="Undo the last change to this list">
            <Icon name="undo" className="h-4 w-4" />
          </button>
          <button type="button" className="btn h-8 px-2.5 text-xs" onClick={() => void suggest()} disabled={busy || noNumber || !model}>
            <Icon name="spark" className="h-3.5 w-3.5" />
            Suggest
          </button>
        </div>
        {noNumber ? (
          <p className="text-xs text-bad">{proto ? "Give the prototype a name to number its parts." : "Name this system by its number (300, 200…) to number its parts."}</p>
        ) : (
          <p role="status" className="text-xs text-muted">
            {suggesting ? `${suggesting}…` : (said ?? (!onModel.on ? "" : filling ? `Press parts in Onshape, or drag a box: they join ${codeOfSection(filling)}.` : "Press a section, then press its parts in Onshape."))}
          </p>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto pb-2" onDragOver={(e) => drag && e.preventDefault()}>
        {b.bridge < 2 && <Notice className="m-2 text-xs">{b.bridge === 1 ? "Colours and picking on the model need the new OrbitParts extension." : "Colours and picking on the model need the OrbitParts extension in Chrome."} The list works without it.</Notice>}
        {onModel.failed && (
          <Notice tone="error" className="m-2 flex items-center gap-2 text-xs">
            <span className="min-w-0 flex-1">{onModel.failed}</span>
            <button type="button" className="btn h-8 text-xs" onClick={onModel.again}>
              Try again
            </button>
          </Notice>
        )}
        {onModel.waiting && <p className="px-3 py-2 text-xs text-muted">Colouring the model…</p>}
        {onModel.known && !onModel.match.size && parts.length > 0 && <Notice tone="warning" className="m-2 text-xs">None of this system&apos;s parts are in the open tab. Open its assembly.</Notice>}
        {onModel.on && model === null && <Notice className="m-2 text-xs">This system has no 3D model in OrbitParts yet, so its parts are only dots in Onshape&apos;s list, and Suggest can&apos;t work. Press Update CAD first.</Notice>}
        {onModel.match.size > 0 && model && onModel.behind > 0 && <Notice className="m-2 text-xs">Update CAD is behind: {plural(onModel.behind, "part")} here changed since. Parts with no colour on the model have a dot in Onshape&apos;s list.</Notice>}
        {onModel.match.size > 0 && onModel.extra > 0 && <p className="px-3 pt-2 text-xs text-muted">{plural(onModel.extra, "part")} in this tab {onModel.extra === 1 ? "isn't" : "aren't"} in the BOM yet.</p>}
        {state.aside && (
          <Notice tone="warning" className="m-2 space-y-2 text-xs">
            <p>Parts were renamed since your last draft, so this opened with their names as they are now.</p>
            <span className="flex gap-2">
              <button type="button" className="btn h-8 text-xs" onClick={state.restore}>
                Restore my draft
              </button>
              <button type="button" className="btn h-8 text-xs" onClick={state.discardAside}>
                Discard it
              </button>
            </span>
          </Notice>
        )}

        {sections.map((s) => {
          const list = partsOf(draft, s.key);
          const closed = folded.has(s.key);
          const on = filling === s.key;
          return (
            <section key={s.key} className={`border-b border-line ${s.sub ? "ml-3 border-l" : ""}`}>
              <div {...dropOn(s.key, null)} className={`flex min-h-10 items-center gap-1 pr-2 ${on ? "bg-accent/15" : "bg-raised"} ${over === s.key ? "ring-2 ring-accent ring-inset" : ""}`}>
                <button type="button" aria-label={closed ? `Unfold ${s.code}` : `Fold ${s.code}`} aria-expanded={!closed} onClick={() => setFolded((f) => (closed ? new Set([...f].filter((k) => k !== s.key)) : new Set([...f, s.key])))} className="flex h-9 w-8 shrink-0 items-center justify-center text-subtle active:scale-[0.98]">
                  <Icon name="chevron" className={`h-3.5 w-3.5 transition-transform ${closed ? "" : "rotate-90"}`} />
                </button>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setFilling(on ? null : s.key);
                    setFocus(null);
                    setSaid(null);
                  }}
                  className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-start"
                >
                  <span aria-hidden className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-black/20" style={{ background: s.color }} />
                  <b translate="no" className="truncate font-mono text-xs tabular-nums">{s.code}</b>
                  <span className="truncate text-xs text-subtle tabular-nums">{on ? "filling" : plural(list.length, "part")}</span>
                </button>
                {s.group && !s.sub && draft.groups.find((g) => g.id === s.group)!.subs.length < MAX_GROUPS && (
                  <button
                    type="button"
                    className={small}
                    disabled={busy}
                    onClick={() => {
                      const r = addSub(draft, s.group!);
                      change({ draft: r.draft });
                      setFilling(r.key);
                      setSaid(null);
                    }}
                  >
                    + Sub-group
                  </button>
                )}
                {s.key !== LOOSE && (
                  <button
                    type="button"
                    aria-label={`Remove ${s.code}`}
                    title={s.sub ? "Remove it: its parts go to the group" : `Remove it: its parts go to ${codeOfSection(LOOSE)}`}
                    className={small}
                    disabled={busy}
                    onClick={() => {
                      change({ draft: removeSection(draft, s.key) });
                      setFilling(null);
                    }}
                  >
                    <Icon name="close" className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {!closed && list.length > 0 && <ul>{list.map((id) => ((c) => (c ? row(id, s.key, c) : null))(codeOf.get(id)))}</ul>}
            </section>
          );
        })}
        {!proto && (
          <button
            type="button"
            className="btn m-2 h-9 text-xs"
            disabled={busy || draft.groups.length >= MAX_GROUPS}
            onClick={() => {
              const r = addGroup(draft);
              change({ draft: r.draft });
              setFilling(r.key);
              setSaid(null);
            }}
          >
            + Group
          </button>
        )}

        {others.length > 0 && (
          <section className="mt-2 border-t border-line">
            <div className="flex min-h-10 items-center gap-2 px-3 py-1">
              <span aria-hidden className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-black/20" style={{ background: UNNAMED }} />
              <b className="text-xs">No number yet</b>
              <span className="text-xs text-subtle tabular-nums">{others.length - bought}</span>
              <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={bought ? "Search, bought parts too" : "Search"} aria-label="Search parts with no number" className={`${field} ml-auto w-44 px-2`} />
            </div>
            <ul>
              {shown.map((p) => (
                <li key={p.id} id={`name-${p.id}`} className={`border-t border-line/60 ${focus === p.id ? "bg-orange-500/10" : ""}`}>
                  <div className="flex items-center gap-1.5 px-2 py-1">
                    <button type="button" onClick={() => pressRow(p.id)} aria-expanded={focus === p.id} title="Show it in Onshape" className="flex min-w-0 flex-1 items-center gap-2 text-start active:scale-[0.99]">
                      {picture(p)}
                      <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-xs">{partTitle(p)}</span>
                    </button>
                    <button type="button" className={small} disabled={busy} onClick={() => join(filling ?? LOOSE, [p.id])}>
                      + {codeOfSection(filling ?? LOOSE)}
                    </button>
                  </div>
                  {focus === p.id && details(p)}
                </li>
              ))}
              {!shown.length && <li className="px-3 py-2 text-xs text-subtle">{q ? "No part matches." : "Every made part has a number."}</li>}
            </ul>
          </section>
        )}
      </div>

      <footer className="max-h-[50dvh] shrink-0 space-y-2 overflow-y-auto border-t border-line px-3 py-2">
        {result?.note && <p className="text-xs text-warn">{result.note}</p>}
        {!!result?.written.length && <p className="text-xs text-ok">{plural(result.written.length, "name")} written in Onshape.</p>}
        {result?.other.map((w) => (
          <div key={w.id} className="flex items-center gap-2 text-xs">
            <p className="min-w-0 flex-1">
              Onshape calls it <b translate="no" dir="auto">{w.now}</b>, not <span translate="no" dir="auto">{w.expected[0]}</span>. Write <b translate="no" dir="auto">{w.to}</b>?
            </p>
            <button type="button" className="btn h-8 text-xs" disabled={busy} onClick={() => void writing.writeMore([{ ...w, expected: [...w.expected, w.now] }])}>
              Write
            </button>
            <button type="button" className={small} disabled={busy} onClick={() => writing.dismiss(w.id)}>
              Leave it
            </button>
          </div>
        ))}
        {!!result?.failed.length && (
          <div className="space-y-1 text-xs">
            <p className="font-semibold text-bad">{plural(result.failed.length, "name")} not written in Onshape:</p>
            <ul className="max-h-28 overflow-y-auto">
              {result.failed.map(({ want, why }) => (
                <li key={want.id}>
                  <b translate="no" dir="auto">{want.to}</b>: {why}
                </li>
              ))}
            </ul>
            <button type="button" className="btn h-8 text-xs" disabled={busy || !writing.canWrite} onClick={() => void writing.writeMore(result.failed.map((f) => f.want))}>
              Try again
            </button>
          </div>
        )}
        {!running && toWrite.length > 0 && (
          <button type="button" className="btn h-9 w-full justify-center text-xs" disabled={busy} onClick={() => void writing.writeMore(toWrite.flatMap((p) => writing.wantOf(p.id, rawName(p))))}>
            Write {plural(toWrite.length, "earlier name")} in Onshape
          </button>
        )}
        {!running && elsewhere.length > 0 && (
          <div className="space-y-1">
            <p className="text-xs text-muted">{plural(elsewhere.length, "name")} can&apos;t be written from here: {writing.canWrite ? "their parts aren't in this tab, or come from another document" : "this isn't the system's own document and branch"}. This way uses the team&apos;s Onshape calls:</p>
            <RenameInOnshape parts={elsewhere} label />
          </div>
        )}
        {clashes > 0 && <p className="text-xs text-bad">{clashes} parts share a number: change one.</p>}
        <div className="flex gap-2">
          {last && (last.names.length > 0 || last.onshape.length > 0) && !running && (
            <button type="button" className="btn h-10 shrink-0 text-xs" disabled={busy} onClick={() => void putBack()}>
              Put back
            </button>
          )}
          <button type="button" className="btn-primary h-10 min-w-0 flex-1 justify-center tabular-nums" disabled={busy || !changes.length || clashes > 0 || noNumber} onClick={() => void apply()}>
            {running ? `${running.text}${running.of ? ` ${running.n}/${running.of}` : ""}…` : changes.length ? `Apply ${plural(changes.length, "name")}` : "Nothing to apply"}
          </button>
        </div>
      </footer>
    </div>
  );
}

// One part's whole name, typed by hand, with no code.
function OneName({ name, busy, onRename }: { name: string; busy: boolean; onRename: (name: string) => void }) {
  const [text, setText] = useState(name);
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onRename(text);
      }}
    >
      <input aria-label="Whole name" dir="auto" translate="no" maxLength={80} value={text} onChange={(e) => setText(e.target.value)} className={`${field} min-w-0 flex-1 px-1.5`} />
      <button type="submit" className="btn h-8 text-xs" disabled={busy || !text.trim() || text.trim() === name}>
        Rename only this
      </button>
    </form>
  );
}
