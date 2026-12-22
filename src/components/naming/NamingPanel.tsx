"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { applyNaming } from "@/app/(app)/naming-actions";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { partTitle, type CardPart } from "@/components/bom/types";
import { ISOLATE_PARTS_EVENT, NAMING_GRAPH_EVENT, setNamingDock, setNamingMenu, type IsolatePartsDetail, type NamingGraphDetail } from "@/components/dashboard/modelEvents";
import { useMaterials } from "@/components/shell/MaterialColors";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { swallowNextClick } from "@/components/ui/longPress";
import { PopupMenu, type MenuItem } from "@/components/ui/PopupMenu";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { useBoxSelect } from "@/components/ui/useBoxSelect";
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
import { addGroup, addSub, allIds, insertParts, keepKnown, LOOSE, partsOf, placeGroup, placeParts, placeSub, removeParts, removeSection, sectionParts, type SectionKey } from "@/lib/naming/draft";
import { closeness, homeSection, type Closeness } from "@/lib/naming/home";
import { suggestDraft, type NamingInput } from "@/lib/naming/suggest";
import { groupParts, teamGroupName } from "@/lib/parts/bomGroups";
import { safeAction } from "@/lib/safeAction";
import { isDone } from "@/lib/status";
import { RenameInOnshape } from "./RenameInOnshape";
import { announceRenames } from "./RenameWindow";

// The Naming window (plan/part-naming.md, Harel 2026-12-19): a system's parts numbered
// 1690-<yy>-<system><group><sub>-<nn><letter>. A window over almost the whole screen (Harel,
// 2026-12-22: "so the 3D view is big and everything is comfortable"): the page's 3D view on the
// left, the section cards on the right, a divider between them; full screen on a phone, with
// Cards | 3D tabs. Parts are small cards with their pictures, dragged by any part of the card;
// groups and sub-groups drag by their heads, which renumbers them. ✓ sets the names in OrbitParts;
// a window then offers to rename them in Onshape.
// Picks (Harel, 2026-12-22): a tap on a card or a part in the 3D view picks it too (no Ctrl
// needed), a tap on a picked one opens its part window, Ctrl+tap unpicks, a box picks many, empty
// space drops them. A part not in the window yet joins it when tapped: into the section whose head
// is pressed, else beside its 3D neighbours. Picked parts and a pressed section light orange in the 3D view.

// `prototype`: a Prototypes entry's prototype (Harel, 2026-12-20): its codes are simpler,
// 1690-<yy>-<prototype name>-<nn>, no letter, no groups.
export type NamingSetup = { systemId: string; year: number; systemName: string; prototype?: boolean };

const storeKey = (systemId: string) => `orbit-naming:${systemId}`;
// What the 3D view lights orange: the picked cards, or a section's parts.
type Focus = { parts: string[] } | { section: SectionKey } | null;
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

  // How the parts sit together in the 3D model (Suggest's graph, components/naming/graph.ts), read
  // once in the background when the panel opens and shared with Suggest. A picked part goes to the
  // section its neighbours are in (lib/naming/home.ts, Harel 2026-12-21). Undefined: no 3D view to
  // ask yet, so the next pick asks again; null: the model couldn't be read.
  const partsRef = useRef(parts);
  useEffect(() => {
    partsRef.current = parts;
  });
  const reading = useRef<Promise<NamingInput | null | undefined> | null>(null);
  const progressTo = useRef<((text: string) => void) | null>(null);
  // Kept with its system, so another system's page never uses it.
  const [read, setRead] = useState<{ systemId: string; near: Closeness } | null>(null);
  const systemId = setup?.systemId;
  const near = open && read && read.systemId === systemId ? read.near : null;
  const readGraph = useCallback((progress?: (text: string) => void) => {
    // Suggest waits on it and shows its steps.
    if (progress) progressTo.current = progress;
    const forSystem = systemId;
    if (!reading.current && forSystem) {
      reading.current = askGraph(
        partsRef.current.map((p) => p.id),
        (text) => progressTo.current?.(text),
      ).then((graph) => {
        if (graph === undefined) reading.current = null;
        else if (graph) setRead({ systemId: forSystem, near: closeness(graph) });
        progressTo.current = null;
        return graph;
      });
    }
    return reading.current ?? Promise.resolve(undefined);
  }, [systemId]);
  useEffect(() => {
    reading.current = null;
    if (open && systemId) void readGraph();
  }, [open, systemId, readGraph]);
  // The section a picked part goes to: beside its neighbours, else the highlighted one.
  const homeOf = (d: NamingDraft, id: string) => {
    if (!near && !reading.current) void readGraph();
    const title = (other: string) => {
      const p = partsRef.current.find((x) => x.id === other);
      return p ? partTitle(p) : null;
    };
    return homeSection(id, d, near, title, number) ?? active;
  };

  // Parts not in the window join it: each in turn, so the later ones can follow the earlier ones in.
  const add = (list: string[]) => setDraft((d) => list.reduce((x, id) => (allIds(x).includes(id) ? x : insertParts(x, homeOf(x, id), [id])), d));
  const picksOf = (f: Focus) => (f && "parts" in f ? f.parts : []);
  // Picked, and in the window (beside their neighbours) if they weren't.
  const pickMany = (list: string[]) => {
    add(list);
    setFocus((f) => ({ parts: [...new Set([...picksOf(f), ...list])] }));
  };
  const unpick = (list: string[]) =>
    setFocus((f) => {
      if (!f || !("parts" in f)) return f;
      const left = f.parts.filter((id) => !list.includes(id));
      return left.length ? { parts: left } : null;
    });
  // A tap on a part in the 3D view (Harel, 2026-12-22). With a section's head pressed, the part goes
  // into that section ("selecting parts from the 3D view should go into that section"); one already
  // there opens. Else it's picked (and joins the window), a picked one opens, Ctrl unpicks.
  const tap = (id: string, ctrl: boolean) => {
    const f = focus;
    if (f && "section" in f) {
      if (sectionParts(draft, f.section).includes(id)) void openPartWindow(id);
      else setDraft((d) => insertParts(d, f.section, [id]));
      return;
    }
    if (picksOf(f).includes(id) && ids.includes(id)) {
      if (ctrl) unpick([id]);
      else void openPartWindow(id);
      return;
    }
    pickMany([id]);
  };
  // A box in the 3D view: into the pressed section, else picked.
  const boxed = (list: string[]) => {
    const f = focus;
    if (f && "section" in f) setDraft((d) => insertParts(d, f.section, list.filter((id) => !sectionParts(d, f.section).includes(id))));
    else pickMany(list);
  };

  // Follows the draft: a part added to the lit section lights too; a part taken out goes dark.
  const focusIds = useMemo(() => {
    if (!focus) return null;
    if ("parts" in focus) {
      const list = focus.parts.filter((id) => ids.includes(id));
      return list.length ? list : null;
    }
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
    readGraph,
    tap,
    pick: (id: string) => tap(id, false),
    add,
    boxed,
    pickMany,
    unpick,
    focus,
    setFocus,
    focusIds,
    drop: (list: string[]) => setDraft((d) => removeParts(d, list)),
    forget: () => setup && localStorage.removeItem(storeKey(setup.systemId)),
  };
}
export type NamingState = ReturnType<typeof useNamingDraft>;


// Section colours for the docked 3D view and the heads' dots: bright, full colours (Harel,
// 2026-12-22: "make the colors of the named parts brighter"), one hue a group; its sub-groups are
// shades of that hue, lighter and darker in turn, so neighbours differ ("different shades"). x00 a
// light steel blue, apart from the grey of parts not in the window.
const HUES = [212, 28, 145, 355, 275, 188, 320, 85, 48];
const SHADES = [14, -12, 26, -22, 7, -6, 20, -17, 32]; // lightness steps from the group's
const LOOSE_COLOR = "#8fb3ff";
const hsl = (h: number, s: number, l: number) => {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const ch = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return `#${ch(0)}${ch(8)}${ch(4)}`;
};
const sectionColor = (gi: number | null, si: number | null) =>
  gi === null ? LOOSE_COLOR : hsl(HUES[gi % HUES.length], 100, Math.max(32, Math.min(84, 60 + (si === null ? 0 : SHADES[si % SHADES.length]))));
// The cards' width (rem), changed with Ctrl + the mouse wheel over them and kept per browser
// (Harel, 2026-12-22).
const CARD_KEY = "orbit-naming-card";
const CARD_DEFAULT = 6.5;
const clampCard = (r: number) => Math.min(13, Math.max(4.5, r));
// The 3D view's share of the window's width, dragged on the divider and kept per browser.
const SPLIT_KEY = "orbit-naming-split";
const SPLIT_DEFAULT = 0.55;
const clampSplit = (f: number) => Math.min(0.75, Math.max(0.25, f));

// Asks the page's 3D view (RobotViewer) for the graph; undefined when there's no 3D view.
function askGraph(partIds: string[], progress: (text: string) => void): Promise<NamingInput | null | undefined> {
  return new Promise((resolve) => {
    const detail: NamingGraphDetail = { partIds, taken: false, resolve, progress };
    window.dispatchEvent(new CustomEvent<NamingGraphDetail>(NAMING_GRAPH_EVENT, { detail }));
    if (!detail.taken) resolve(undefined);
  });
}

// What's being dragged and where it would land.
// A dragged card carries the other picked cards with it (`ids`, the dragged one among them); an
// Other parts tile is a part not in the window yet (Harel, 2026-12-22: drag them into a section).
type Dragged = { kind: "part"; id: string; ids?: string[] } | { kind: "group"; id: string } | { kind: "sub"; id: string };
// Cards: a section and a place in it, or Other parts (out of the window). Sections: a place among
// the other groups, or among a group's other sub-groups.
type Target = { key: SectionKey; index: number } | { others: true } | { group: number } | { groupId: string; index: number };
type Drag = { what: Dragged; to: Target | null };
const sameTarget = (a: Target | null, b: Target | null) => JSON.stringify(a) === JSON.stringify(b);
// The right-click menu: on parts (picked cards, a tile), or on a section's head.
type Menu = { x: number; y: number; ids: string[] } | { x: number; y: number; section: SectionKey; code: string };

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
  const moved = useRef(false); // the press became a drag: its click doesn't pick
  const listRef = useRef<HTMLDivElement | null>(null);
  // Picked cards are the parts lit orange in the 3D view (state.focus; a section head's press
  // lights that section instead). The right-click menu (a long press on touch) acts on them;
  // dragging a picked card moves them all.
  const focus = state.focus;
  const picked = useMemo<ReadonlySet<string>>(() => new Set(focus && "parts" in focus ? focus.parts : []), [focus]);
  const setFocus = state.setFocus;
  const setPicked = useCallback(
    (next: (p: ReadonlySet<string>) => ReadonlySet<string>) =>
      setFocus((f) => {
        const p = next(new Set(f && "parts" in f ? f.parts : []));
        return p.size ? { parts: [...p] } : null;
      }),
    [setFocus],
  );
  const pickedIds = state.ids.filter((id) => picked.has(id));
  const pickedRef = useRef<string[]>([]);
  useEffect(() => {
    pickedRef.current = pickedIds;
  });
  const [menu, setMenu] = useState<Menu | null>(null);
  const closeMenu = useCallback(() => setMenu(null), [setMenu]);
  // On a picked card: every picked card. On one not picked: that card, picked alone. On a part not
  // in the window: just it.
  const openCardMenu = (x: number, y: number, id: string) => {
    const picks = pickedRef.current;
    if (picks.includes(id)) return setMenu({ x, y, ids: picks });
    if (state.ids.includes(id)) setPicked(() => new Set([id]));
    setMenu({ x, y, ids: [id] });
  };
  const openSectionMenu = (x: number, y: number, section: SectionKey, code: string) => setMenu({ x, y, section, code });
  const lastPointer = useRef("mouse");
  // Folded sections show only their head and count (Harel, 2026-12-21); they still take drops
  // and Move to. Kept while the panel is open.
  const [folded, setFolded] = useState<ReadonlySet<SectionKey>>(new Set());
  const fold = (key: SectionKey) => setFolded((f) => (f.has(key) ? new Set([...f].filter((k) => k !== key)) : new Set([...f, key])));

  // While cards are dragged the panel shows the drop's result live (Harel, 2026-12-21): the other
  // cards make room, the dragged ones sit faded where they'd land, with the numbers they'd get.
  // A dragged section moves live the same way, every section folded to its head meanwhile (Harel,
  // 2026-12-22: "improve the dragging of whole sections"). The drop keeps exactly this; Esc or
  // letting go outside the list puts everything back.
  // Set when the drag begins (begin() in press), so the same array all through the drag.
  const dragged = drag?.what;
  const dragIds = useMemo(() => (dragged?.kind === "part" ? (dragged.ids ?? [dragged.id]) : null), [dragged]);
  const dropAt = dragIds && drag?.to && "key" in drag.to ? drag.to : null;
  const toOthers = !!dragIds && !!drag?.to && "others" in drag.to;
  const sectionDrag = dragged && dragged.kind !== "part" ? dragged : null;
  const view = useMemo(() => {
    const to = drag?.to;
    if (!drag || !to) return draft;
    if (dragIds) return "key" in to ? placeParts(draft, to.key, dragIds, to.index) : "others" in to ? removeParts(draft, dragIds) : draft;
    if (drag.what.kind === "group" && "group" in to) return placeGroup(draft, drag.what.id, to.group);
    if (drag.what.kind === "sub" && "groupId" in to) return placeSub(draft, drag.what.id, to.groupId, to.index);
    return draft;
  }, [draft, drag, dragIds]);
  const lifted = useMemo(() => new Set(dragIds ?? []), [dragIds]);

  // Each part's new name, as placed now (or as the drag would place it).
  const placed = useMemo(() => placeDraft(view, nums), [view, nums]);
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

  // The system's parts not in the window yet: the page's rows are under it, so they're tapped here,
  // found by a search or sorted into the system page's groups (Harel, 2026-12-22).
  const others = useMemo(() => parts.filter((p) => !state.ids.includes(p.id) && !p.removedFromCadAt), [parts, state.ids]);
  const [othersOpen, setOthersOpen] = useState(true);
  const [otherQuery, setOtherQuery] = useState("");
  const [otherSorted, setOtherSorted] = useState(false);
  const materials = useMaterials();
  const shownOthers = useMemo(() => {
    const q = otherQuery.trim().toLowerCase();
    return q ? others.filter((p) => [partTitle(p), p.displayName, p.onshapeName, p.material].some((t) => t?.toLowerCase().includes(q))) : others;
  }, [others, otherQuery]);
  const otherGroups = useMemo(() => {
    if (!otherSorted) return null;
    const items = materials.flatMap((g) => g.items.map((i) => ({ id: i.id, name: i.name, category: g.id, raw: g.raw, specs: i.specs })));
    return groupParts(shownOthers, items);
  }, [otherSorted, materials, shownOthers]);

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
    // The graph the panel read when it opened (or is still reading): every part of the system, so
    // here only the made ones and the links between them.
    const all = await state.readGraph(setSuggestNote);
    const wanted = new Set(candidates.map((p) => p.id));
    // Other parts only tie the made ones together (suggest.ts `made`).
    const graph = all && { ...all, copies: all.copies.map((c) => ({ ...c, made: wanted.has(c.part) })) };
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

  // Reset all (Harel, 2026-12-22): an empty window, nothing typed. Names already applied stay.
  const resetAll = async () => {
    if (!(await askConfirm({ title: "Reset all?", body: "Every part leaves the window, and typed numbers, letters and words are cleared. Names already applied stay as they are.", confirm: "Reset", danger: true }))) return;
    setDraft({ loose: [], groups: [] });
    setLetters({});
    setNums({});
    setTexts({});
    setActive(LOOSE);
    setFocus(null);
  };

  // A typed number moves its part to that place in its section (Harel, 2026-12-22: "when changing
  // the number of a part change its order"): after the parts numbered below it. A number past the
  // end stays typed, so the gap shows.
  const commitNumber = (id: string, key: SectionKey, v: number) => {
    if (!(v > 0)) return; // cleared: it numbers by its place again
    const rest = without(nums, id);
    const at = partsOf(draft, key).filter((x) => x !== id && (codeOf.get(x)?.n ?? 0) < v).length;
    const next = placeParts(draft, key, [id], at);
    const now = placeDraft(next, rest).find((p) => p.partId === id);
    setDraft(next);
    setNums(now?.n === v ? rest : { ...rest, [id]: v });
  };
  // A section typed over a card's code ("31" of 311-04): the part moves there once confirmed.
  const sectionAt = (digits: string): SectionKey | null => {
    if (!/^\d\d$/.test(digits)) return null;
    const [g, s] = [Number(digits[0]), Number(digits[1])];
    if (g === 0) return s === 0 ? LOOSE : null;
    const group = draft.groups.slice(0, MAX_GROUPS)[g - 1];
    if (!group) return null;
    if (s === 0) return `g:${group.id}`;
    const sub = group.subs.slice(0, MAX_GROUPS)[s - 1];
    return sub ? `s:${sub.id}` : null;
  };
  const commitSection = async (id: string, from: SectionKey, digits: string) => {
    const key = sectionAt(digits);
    const code = `${sys}${digits}`;
    if (!key) return toast(`There's no section ${code}: add it first.`, true);
    if (key === from) return;
    const part = byId.get(id);
    if (!(await askConfirm({ title: `Move to ${code}?`, body: `${part ? partTitle(part) : "The part"} goes to the end of ${code}.`, confirm: "Move" }))) return;
    setDraft((d) => insertParts(d, key, [id]));
    setNums((all) => without(all, id));
  };

  // Where a drag would land, from what's under the pointer.
  const targetAt = (what: Dragged, x: number, y: number): Target | null => {
    const list = listRef.current;
    const under = document.elementFromPoint(x, y);
    const was = dragRef.current?.to ?? null;
    if (!list || !under || !list.contains(under)) return null;
    if (what.kind === "part") {
      const ids = what.ids ?? [what.id];
      // Back to Other parts: out of the window.
      if (under.closest("[data-name-others]")) return ids.some((id) => state.ids.includes(id)) ? { others: true } : null;
      const card = under.closest<HTMLElement>("[data-name-card]");
      // Over the gap itself (the dragged cards where they'd land): it stays put, so the cards that
      // made room don't slide back under the pointer.
      if (card?.dataset.gap !== undefined && card) return was;
      if (card) {
        const r = card.getBoundingClientRect();
        return { key: card.dataset.key!, index: Number(card.dataset.index) + (x > r.left + r.width / 2 ? 1 : 0) };
      }
      const section = under.closest<HTMLElement>("[data-name-section]");
      if (!section) return null;
      const key = section.dataset.key!;
      // Between cards of the section the gap is already in: it stays; else the section's end.
      if (was && "key" in was && was.key === key) return was;
      return { key, index: partsOf(draft, key).filter((id) => !ids.includes(id)).length };
    }
    // A section: its place is how many of the others' heads are above the pointer. The dragged one
    // moves live to where the pointer is, so the others make room and don't come back under it.
    const above = (els: HTMLElement[]) => els.filter((el) => el.dataset.id !== what.id && el.getBoundingClientRect().top + 18 < y).length;
    if (what.kind === "group") return { group: above([...list.querySelectorAll<HTMLElement>("[data-name-group]")]) };
    const groupEls = [...list.querySelectorAll<HTMLElement>("[data-name-group]")];
    const g = under.closest<HTMLElement>("[data-name-group]") ?? (under.closest("[data-name-loose]") ? groupEls[0] : null);
    if (!g) return was;
    return { groupId: g.dataset.id!, index: above([...g.querySelectorAll<HTMLElement>("[data-name-sub]")]) };
  };

  // A dragged section's head stays under the pointer when the sections fold to their heads.
  const anchor = useRef<{ key: string; top: number } | null>(null);
  // A press on a card, a tile or a section head: a mouse drags once it moves, a finger once it
  // holds still; a finger held still and let go opens the menu (`onHold`).
  const press = (pressed: Dragged, onHold?: (x: number, y: number) => void) => (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest("input, button, select, textarea")) return;
    let what = pressed;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const touch = e.pointerType === "touch";
    const source = e.currentTarget;
    moved.current = false;
    let started = false;
    let wandered = false; // moved since the drag began (a held finger let go in place opens the menu)
    let px = x0;
    let py = y0;
    let ghost: Ghost | null = null;
    const begin = () => {
      started = true;
      moved.current = true;
      // A picked card takes the other picked cards with it (Harel, 2026-12-22: "they all drag together").
      if (what.kind === "part") what = { ...what, ids: pickedRef.current.includes(what.id) ? pickedRef.current : [what.id] };
      else anchor.current = { key: `${what.kind === "group" ? "g" : "s"}:${what.id}`, top: source.getBoundingClientRect().top };
      if (source instanceof HTMLElement) ghost = liftGhost(source, x0, y0, what.kind === "part" ? what.ids!.length : 1);
      window.addEventListener("keydown", esc, true);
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
      if (Math.hypot(px - x0, py - y0) >= MOVE_PX) wandered = true;
      // Straight to the copy under the pointer; the page renders only when the landing place changes.
      ghost?.move(px, py);
      const list = listRef.current;
      if (list) {
        const r = list.getBoundingClientRect();
        if (ev.clientY < r.top + 28) list.scrollBy(0, -10);
        else if (ev.clientY > r.bottom - 28) list.scrollBy(0, 10);
      }
      const to = targetAt(what, ev.clientX, ev.clientY);
      if (dragRef.current && sameTarget(dragRef.current.to, to)) return;
      dragRef.current = { what, to };
      setDrag(dragRef.current);
    };
    // Esc drops nothing and puts everything back.
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      end(false);
    };
    const end = (drop?: boolean) => {
      window.clearTimeout(hold);
      window.removeEventListener("keydown", esc, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      ghost?.remove();
      const d = dragRef.current;
      dragRef.current = null;
      anchor.current = null;
      setDrag(null);
      // Only the click this release makes is a drag's; the next one is a tap again.
      if (started) window.setTimeout(() => (moved.current = false), 0);
      if (touch && started && !wandered && onHold) {
        swallowNextClick();
        onHold(x0, y0);
        return;
      }
      if (!drop || !d?.to) return;
      const to = d.to;
      const w = d.what;
      // Exactly what the drag showed: the cards settle into the gap.
      if (w.kind === "part" && "key" in to) setDraft((x) => placeParts(x, to.key, w.ids ?? [w.id], to.index));
      else if (w.kind === "part" && "others" in to) {
        state.drop(w.ids ?? [w.id]);
        state.unpick(w.ids ?? [w.id]);
      } else if (w.kind === "group" && "group" in to) setDraft((x) => placeGroup(x, w.id, to.group));
      else if (w.kind === "sub" && "groupId" in to) setDraft((x) => placeSub(x, w.id, to.groupId, to.index));
    };
    const up = () => end(started);
    const cancel = () => end(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };
  // Once a finger has picked something up, the list mustn't scroll under it. Registered up front
  // (not passive), so the browser lets it cancel the touch's scrolling. Ctrl + the wheel (a
  // trackpad's pinch) sizes the cards instead of the page (Harel, 2026-12-22).
  const [cardRem, setCardRem] = useState(CARD_DEFAULT);
  const cardSaved = useRef(false);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const stop = (e: TouchEvent) => {
      if (dragRef.current) e.preventDefault();
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setCardRem((r) => clampCard(r * Math.exp(-e.deltaY * 0.001)));
    };
    list.addEventListener("touchmove", stop, { passive: false });
    list.addEventListener("wheel", wheel, { passive: false });
    return () => {
      list.removeEventListener("touchmove", stop);
      list.removeEventListener("wheel", wheel);
    };
  }, []);
  useEffect(() => {
    if (!cardSaved.current) return;
    try {
      localStorage.setItem(CARD_KEY, cardRem.toFixed(2));
    } catch {}
  }, [cardRem]);
  // Box select over the cards and the Other parts tiles: from empty space, as on the BOM (Harel,
  // 2026-12-22); the boxed parts are picked (and join the window).
  const boxArea = useBoxSelect({
    enabled: true,
    within: true,
    selector: "[data-name-card]:not([data-gap]), [data-other]",
    keyOf: (el) => el.dataset.part ?? null,
    onBox: (keys) => state.pickMany(keys),
  });
  const setList = useCallback(
    (el: HTMLDivElement | null) => {
      listRef.current = el;
      boxArea(el);
    },
    [boxArea],
  );

  // Cards and heads slide to their new places (a drag making room, a drop, Move to, folding)
  // instead of jumping: each one's place in the list is kept, and one that moved animates from
  // where it was seen (mid-slide included) to where it is now. offsetLeft / offsetTop: its place in
  // the list (the list is their offset parent), not moved by scrolling or by a running slide. When
  // the sections fold for a section drag (or unfold after it) they jump.
  const spots = useRef(new Map<string, { x: number; y: number }>());
  const wasFolded = useRef(false);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const a = anchor.current;
    if (a && sectionDrag) {
      anchor.current = null;
      const h = list.querySelector<HTMLElement>(`[data-head-key="${a.key}"]`);
      if (h) list.scrollTop += h.getBoundingClientRect().top - a.top;
    }
    const jump = wasFolded.current !== !!sectionDrag;
    wasFolded.current = !!sectionDrag;
    const calm = jump || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, { x: number; y: number }>();
    for (const el of list.querySelectorAll<HTMLElement>("[data-name-card], [data-head-key]")) {
      const id = el.dataset.part ?? `h:${el.dataset.headKey}`;
      const now = { x: el.offsetLeft, y: el.offsetTop };
      next.set(id, now);
      const was = spots.current.get(id);
      if (calm || !was || (was.x === now.x && was.y === now.y)) continue;
      const seen = new DOMMatrixReadOnly(getComputedStyle(el).transform === "none" ? undefined : getComputedStyle(el).transform);
      el.getAnimations().forEach((x) => x.cancel());
      el.animate([{ transform: `translate(${was.x - now.x + seen.m41}px, ${was.y - now.y + seen.m42}px)` }, { transform: "none" }], { duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" });
    }
    spots.current = next;
  });

  // The page's own 3D view (one model loaded, not two) docks over the window's 3D pane (Harel,
  // 2026-12-21: "a 3D view so I can check against it"): the window tells it where the pane is and
  // each part's section colour (modelEvents NAMING_DOCK_EVENT); picked cards light orange through
  // the bulk focus. A page with no 3D view (a system with no Onshape assembly) shows cards only.
  const [hasViewer, setHasViewer] = useState(false);
  const [split, setSplit] = useState(SPLIT_DEFAULT);
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- page check and browser-only preferences */
    setHasViewer(!!document.getElementById("viewer"));
    const saved = Number(localStorage.getItem(SPLIT_KEY));
    if (saved > 0) setSplit(clampSplit(saved));
    const card = Number(localStorage.getItem(CARD_KEY));
    if (card > 0) setCardRem(clampCard(card));
    cardSaved.current = true;
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  // A phone shows one at a time.
  const [tab, setTab] = useState<"cards" | "3d">("cards");
  const dock3d = hasViewer && (!phone || tab === "3d");
  const bodyRef = useRef<HTMLDivElement>(null);
  const saveSplit = (f: number) => {
    setSplit(f);
    try {
      localStorage.setItem(SPLIT_KEY, String(f));
    } catch {}
  };
  // The divider follows the pointer; a double-click puts it back.
  const dragSplit = (e: React.PointerEvent) => {
    const body = bodyRef.current;
    if (!body || e.button !== 0) return;
    e.preventDefault();
    const box = body.getBoundingClientRect();
    let f = split;
    const move = (ev: PointerEvent) => {
      f = clampSplit((ev.clientX - box.left) / box.width);
      setSplit(f);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.body.style.removeProperty("cursor");
      saveSplit(f);
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const slotRef = useRef<HTMLDivElement>(null);
  const dockColors = useMemo(() => {
    const out: Record<string, string> = {};
    view.loose.forEach((id) => (out[id] = sectionColor(null, null)));
    view.groups.slice(0, MAX_GROUPS).forEach((g, gi) => {
      g.parts.forEach((id) => (out[id] = sectionColor(gi, null)));
      g.subs.slice(0, MAX_GROUPS).forEach((sub, si) => sub.parts.forEach((id) => (out[id] = sectionColor(gi, si))));
    });
    return out;
  }, [view]);
  useEffect(() => {
    const slot = slotRef.current;
    if (!dock3d || !slot) return;
    const send = () => {
      const r = slot.getBoundingClientRect();
      setNamingDock({ rect: { left: r.left, top: r.top, width: r.width, height: r.height }, colors: dockColors });
    };
    send();
    const watch = new ResizeObserver(send);
    watch.observe(slot);
    window.addEventListener("resize", send);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", send);
    };
  }, [dock3d, dockColors]);
  // Back to the page when the window closes (or a phone switches to Cards).
  useEffect(() => {
    if (!dock3d) return;
    return () => setNamingDock(null);
  }, [dock3d]);

  // Every section as the menus list it, with its code.
  const groups = view.groups.slice(0, MAX_GROUPS);
  const places: [SectionKey, string][] = [[LOOSE, proto ? token || "?" : `${sys}00`]];
  groups.forEach((g, gi) => {
    places.push([`g:${g.id}`, `${sys}${gi + 1}0`]);
    g.subs.slice(0, MAX_GROUPS).forEach((s, si) => places.push([`s:${s.id}`, `${sys}${gi + 1}${si + 1}`]));
  });
  const isolate = (ids: string[]) => {
    const detail: IsolatePartsDetail = { partIds: ids, taken: false };
    window.dispatchEvent(new CustomEvent<IsolatePartsDetail>(ISOLATE_PARTS_EVENT, { detail }));
    if (!detail.taken) toast("Isolate works on the 3D view: wait for it to load (or build it), then try again.", true);
  };
  // The menu on parts (Harel, 2026-12-21/22): Isolate, Move to every other section, Remove (back to
  // Other parts). Parts not in the window yet get Move to as well, which adds them.
  const partItems = (ids: string[], withIsolate: boolean): MenuItem[][] => {
    const inside = ids.filter((id) => state.ids.includes(id));
    const moves = places
      .filter(([key]) => !ids.every((id) => partsOf(draft, key).includes(id)))
      .map(([key, code]): MenuItem => ({ label: `Move to ${code}`, run: () => setDraft((d) => insertParts(d, key, ids)) }));
    const remove: MenuItem[] = inside.length
      ? [
          {
            label: inside.length > 1 ? `Remove ${inside.length} parts` : "Remove",
            run: () => {
              state.drop(inside);
              state.unpick(inside);
            },
          },
        ]
      : [];
    return [withIsolate ? [{ label: "Isolate", run: () => isolate(ids) }] : [], moves, remove].filter((g) => g.length > 0);
  };
  // The menu on a section's head (Harel, 2026-12-22: "add isolate to the right click menu when
  // pressing it on a section").
  const sectionItems = (key: SectionKey): MenuItem[][] => {
    const ids = sectionParts(draft, key);
    return [
      [
        ...(ids.length ? [{ label: "Isolate", run: () => isolate(ids) }, { label: "Pick its parts", run: () => setFocus({ parts: ids }) }] : []),
        { label: folded.has(key) ? "Unfold" : "Fold", run: () => fold(key) },
      ],
    ];
  };
  // The docked 3D view's right-click menu gets the same lines (Move to, Remove): on every picked
  // part when the menu is on one of them, else on the parts under the pointer.
  useEffect(() => {
    setNamingMenu((ids) => partItems(ids.some((id) => pickedRef.current.includes(id)) ? pickedRef.current : ids, false).flat());
  });
  useEffect(() => () => setNamingMenu(null), []);
  const menuTitle = (m: Menu) => {
    if ("section" in m) return m.code;
    if (m.ids.length > 1) return `${m.ids.length} parts`;
    const p = byId.get(m.ids[0]);
    return p ? partTitle(p) : "1 part";
  };

  const groupTo = sectionDrag?.kind === "group" ? sectionDrag.id : null;
  const gridStyle = { gridTemplateColumns: `repeat(auto-fill,minmax(${cardRem}rem,1fr))` };
  const thumbStyle = { height: `${(cardRem * 0.54).toFixed(2)}rem` };

  // `index`: the card's place in its section counted without the dragged cards (what a drop
  // aims at); null for a dragged card, drawn as the gap where it would land.
  const card = (id: string, key: SectionKey, index: number | null) => {
    const part = byId.get(id);
    if (!part) return null;
    const c = codeOf.get(id)!;
    const lit = picked.has(id);
    const original = originalName(part, proto);
    const text = texts[id];
    const gap = index === null;
    const field = "h-6 rounded border border-line bg-surface text-center font-mono text-[0.6875rem] font-semibold tabular-nums focus:border-accent focus:outline-none pointer-coarse:h-7";
    return (
      <div
        key={id}
        data-name-card=""
        data-part={id}
        data-key={key}
        data-index={index ?? undefined}
        data-gap={gap ? "" : undefined}
        // Box select starts on empty space only: a press here drags the card.
        data-no-box=""
        onPointerDown={(e) => press({ kind: "part", id }, (x, y) => openCardMenu(x, y, id))(e)}
        onClick={(e) => {
          if (moved.current || (e.target as Element).closest("input, button")) return;
          // A tap picks (no Ctrl needed), a tap on a picked card opens its part, Ctrl+tap unpicks
          // (Harel, 2026-12-22).
          if (e.ctrlKey || e.metaKey) setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set([...p, id])));
          else if (picked.has(id)) void openPartWindow(id);
          else setPicked((p) => new Set([...p, id]));
        }}
        title={partTitle(part)}
        className={`relative flex min-w-0 cursor-grab flex-col gap-1 rounded-md border bg-raised p-1 active:cursor-grabbing ${gap ? "border-dashed border-accent opacity-50" : c.clash ? "border-rose-500" : lit ? "border-orange-500" : "border-line"} ${lit && !gap ? "ring-2 ring-orange-500" : ""}`}
      >
        {/* The name on top: its section, then the number and the letter, all typed over. */}
        <div className="flex min-w-0 items-center gap-0.5 font-mono text-[0.6875rem] tabular-nums">
          {proto ? (
            <span className="truncate text-subtle">{c.section}-</span>
          ) : (
            <>
              <span className="text-subtle">{sys}</span>
              <TypedInput
                label="Section"
                value={c.section.slice(String(sys).length)}
                max={2}
                title="Type another section to move the part there"
                onCommit={(v) => void commitSection(id, key, v)}
                className={`${field} w-6`}
              />
              <span className="text-subtle">-</span>
            </>
          )}
          <TypedInput
            label="Number"
            value={String(c.n).padStart(2, "0")}
            max={3}
            title={c.typed ? "Typed: clear it to number by place" : "Type a number to move the part to that place"}
            onLive={(v) => setNums((all) => (Number(v) > 0 ? { ...all, [id]: Number(v) } : without(all, id)))}
            onCommit={(v) => commitNumber(id, key, Number(v))}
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
        <div className="relative flex items-center justify-center overflow-hidden rounded bg-white/90" style={thumbStyle}>
          {part.thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed R2 links, unoptimized images
            <img src={part.thumbUrl} alt="" draggable={false} className="h-full w-full object-contain" />
          ) : (
            <span className="px-1 text-center text-[0.625rem] leading-tight text-slate-500">No picture</span>
          )}
          <button
            type="button"
            aria-label={`Take ${partTitle(part)} out`}
            onClick={() => {
              state.drop([id]);
              state.unpick([id]);
            }}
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
            <span dir="auto" translate="no" className="truncate">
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
    const list = partsOf(view, key);
    const empty = !list.length;
    let at = 0;
    return (
      <div data-name-section="" data-key={key} className="grid gap-1.5 p-1.5" style={gridStyle}>
        {list.map((id) => card(id, key, lifted.has(id) ? null : at++))}
        {empty && <p className="col-span-full py-1.5 text-center text-[0.6875rem] text-subtle">{active === key ? "Tap parts to add them here" : "Empty"}</p>}
      </div>
    );
  };
  // Folded by hand, or while a section is dragged (every section's cards; a group drag the
  // sub-groups too).
  const shut = (key: SectionKey) => folded.has(key) || !!sectionDrag;

  const head = (key: SectionKey, code: string, count: number, actions: React.ReactNode, dragged?: Dragged, color?: string) => {
    const on = active === key;
    const closed = shut(key);
    const lit = !!state.focus && "section" in state.focus && state.focus.section === key;
    const moving = !!dragged && sectionDrag?.id === dragged.id;
    return (
      <div
        data-head-key={key}
        data-code={code}
        data-no-box=""
        // Folded, the head takes the cards dropped on it.
        {...(closed && { "data-name-section": "", "data-key": key })}
        onPointerDown={dragged ? (e) => press(dragged, (x, y) => openSectionMenu(x, y, key, code))(e) : undefined}
        onClick={() => {
          if (moved.current) return;
          setActive(key);
          state.setFocus(lit ? null : { section: key });
        }}
        className={`flex h-9 items-center gap-1.5 border-l-[3px] pr-2 pl-1.5 text-sm ${dragged ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"} ${moving ? "border-dashed border-accent bg-accent/15 opacity-70 outline-2 outline-dashed outline-accent" : on ? "border-accent bg-accent/10" : "border-transparent bg-raised/60 hover:bg-raised"} ${dropAt?.key === key ? "bg-accent/20 ring-2 ring-inset ring-accent" : ""}`}
        title={lit ? "Parts you tap in the 3D view go here (tap again to stop)" : "Tap: parts you tap in the 3D view go here"}
      >
        <button
          type="button"
          aria-label={folded.has(key) ? `Unfold ${code}` : `Fold ${code}`}
          aria-expanded={!folded.has(key)}
          onClick={(e) => {
            e.stopPropagation();
            fold(key);
          }}
          className="-ml-0.5 flex h-7 w-6 shrink-0 items-center justify-center rounded text-subtle hover:bg-surface hover:text-fg active:scale-[0.98] pointer-coarse:h-8 pointer-coarse:w-8"
        >
          <Icon name="chevron" className={`h-3.5 w-3.5 transition-transform ${closed ? "" : "rotate-90"}`} />
        </button>
        {dragged && <span className="text-xs text-subtle">⠿</span>}
        {/* Its colour in the window's 3D view. */}
        {color && hasViewer && <span aria-hidden className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/20" style={{ background: color }} />}
        <span className={`font-mono text-xs font-semibold tabular-nums ${lit ? "rounded bg-orange-500 px-1 text-white" : ""}`}>{code}</span>
        <span className="min-w-0 flex-1 truncate text-[0.6875rem] text-subtle tabular-nums">
          {count} part{count === 1 ? "" : "s"}
        </span>
        {actions}
      </div>
    );
  };

  const smallBtn = "flex h-7 shrink-0 items-center justify-center rounded px-1.5 text-xs text-subtle hover:bg-surface hover:text-fg active:scale-[0.98] pointer-coarse:h-8";
  const sections = (
    <>
      <div data-name-loose="">
        {head(LOOSE, places[0][1], view.loose.length, null, undefined, sectionColor(null, null))}
        {!shut(LOOSE) && grid(LOOSE)}
      </div>
      {groups.map((g, gi) => {
        const gk = `g:${g.id}`;
        const total = g.parts.length + g.subs.reduce((n, s) => n + s.parts.length, 0);
        const subs = g.subs.slice(0, MAX_GROUPS);
        return (
          <div key={g.id} data-name-group="" data-gi={gi} data-id={g.id} className="border-t border-line">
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
              sectionColor(gi, null),
            )}
            {!shut(gk) && grid(gk)}
            {!folded.has(gk) &&
              groupTo === null &&
              subs.map((s, si) => {
                const sk = `s:${s.id}`;
                return (
                  <div key={s.id} data-name-sub="" data-si={si} data-id={s.id} data-group={g.id} className="ml-3 border-l border-line">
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
                      sectionColor(gi, si),
                    )}
                    {!shut(sk) && grid(sk)}
                  </div>
                );
              })}
          </div>
        );
      })}
    </>
  );

  const header = (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
      <span className="font-semibold">Naming</span>
      <span className="text-xs text-subtle tabular-nums">{state.ids.length} parts</span>
      {phone && hasViewer && (
        <div role="tablist" aria-label="Naming view" className="ml-2 flex rounded-md border border-line-strong p-0.5 text-xs font-semibold">
          {(["cards", "3d"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`h-8 rounded px-3 active:scale-[0.98] pointer-coarse:h-9 ${tab === t ? "bg-accent text-white" : "text-fg-2"}`}
            >
              {t === "cards" ? "Cards" : "3D"}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={apply}
        disabled={!!busy}
        title={changes.length ? `Rename ${changes.length} part${changes.length === 1 ? "" : "s"} in OrbitParts` : "Every part already has this name"}
        aria-label="Apply names"
        className="ml-auto flex h-9 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-sm font-semibold text-white hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50"
      >
        {busy === "apply" ? <Icon name="clock" className="h-4 w-4" /> : <CheckIcon className="h-4 w-4" />}
        {!phone && "Apply"}
      </button>
      <button type="button" onClick={onClose} aria-label="Close Naming" title="Close (Esc)" className="flex h-9 w-9 items-center justify-center rounded-md border border-line-strong text-fg-2 hover:bg-raised active:scale-[0.98]">
        <Icon name="close" className="h-4 w-4" />
      </button>
    </div>
  );

  // Parts not in the window yet, as small tiles: a tap adds one (beside its 3D neighbours, or into
  // the pressed section) and picks it; a drag drops it into a section; cards dragged here leave.
  const tile = (p: CardPart) => (
    <div
      key={p.id}
      role="button"
      tabIndex={0}
      data-other=""
      data-part={p.id}
      data-no-box=""
      onPointerDown={(e) => press({ kind: "part", id: p.id }, (x, y) => openCardMenu(x, y, p.id))(e)}
      onClick={() => !moved.current && state.pick(p.id)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), state.pick(p.id))}
      title={`Add ${partTitle(p)}`}
      className="flex min-w-0 cursor-grab flex-col gap-1 rounded-md border border-dashed border-line bg-raised/50 p-1 text-left hover:border-accent active:cursor-grabbing"
    >
      <span className="flex items-center justify-center overflow-hidden rounded bg-white/90" style={{ height: `${(cardRem * 0.46).toFixed(2)}rem` }}>
        {p.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed R2 links, unoptimized images
          <img src={p.thumbUrl} alt="" draggable={false} className="h-full w-full object-contain" />
        ) : (
          <span className="px-1 text-center text-[0.625rem] leading-tight text-slate-500">No picture</span>
        )}
      </span>
      <span translate="no" className="truncate text-[0.6875rem] text-fg-2">
        {partTitle(p)}
      </span>
    </div>
  );
  const otherList = others.length > 0 && (
    <div data-name-others="" className={`border-t border-line ${toOthers ? "bg-rose-500/10 ring-2 ring-inset ring-rose-500/60" : ""}`}>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 px-1.5 py-1">
        <button type="button" onClick={() => setOthersOpen((o) => !o)} aria-expanded={othersOpen} className="flex h-8 items-center gap-1.5 rounded pr-1 text-left text-sm hover:bg-raised active:scale-[0.99] pointer-coarse:h-9">
          <Icon name="chevron" className={`h-3.5 w-3.5 text-subtle transition-transform ${othersOpen ? "rotate-90" : ""}`} />
          <span className="font-semibold">Other parts</span>
          <span className="text-[0.6875rem] text-subtle tabular-nums">{otherQuery ? `${shownOthers.length} / ${others.length}` : others.length}</span>
        </button>
        {toOthers ? (
          <span className="ml-auto text-xs font-semibold text-rose-500">Drop to take out of Naming</span>
        ) : (
          othersOpen && (
            <div className="ml-auto flex items-center gap-1.5">
              <label className="relative">
                <Icon name="search" className="pointer-events-none absolute top-1/2 left-1.5 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
                <input
                  type="search"
                  value={otherQuery}
                  onChange={(e) => setOtherQuery(e.target.value)}
                  placeholder="Search"
                  aria-label="Search other parts"
                  className="h-8 w-36 rounded-md border border-line bg-surface pr-1.5 pl-6 text-xs focus:border-accent focus:outline-none pointer-coarse:h-9 sm:w-44"
                />
              </label>
              <button
                type="button"
                aria-pressed={otherSorted}
                onClick={() => setOtherSorted((s) => !s)}
                title="Sort into groups, as on the system page (aluminium, 3D prints, screws…)"
                className={`flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-semibold active:scale-[0.98] pointer-coarse:h-9 ${otherSorted ? "border-accent bg-accent text-white" : "border-line-strong text-fg-2 hover:bg-raised"}`}
              >
                <Icon name="layers" className="h-3.5 w-3.5" />
                Filter
              </button>
            </div>
          )
        )}
      </div>
      {othersOpen &&
        (otherGroups ? (
          otherGroups.map((g) => (
            <div key={g.key}>
              <p className="flex items-center gap-1.5 px-2 pt-1.5 text-[0.6875rem] font-semibold text-muted">
                <span translate={teamGroupName(g.key) ? "no" : undefined}>{g.name}</span>
                <span className="font-normal text-subtle tabular-nums">{g.parts.length}</span>
              </p>
              <div className="grid gap-1.5 p-1.5" style={gridStyle}>
                {g.parts.map((p) => tile(p))}
              </div>
            </div>
          ))
        ) : shownOthers.length ? (
          <div className="grid gap-1.5 p-1.5" style={gridStyle}>
            {shownOthers.map((p) => tile(p))}
          </div>
        ) : (
          <p className="px-3 pb-2 text-xs text-subtle">No part matches.</p>
        ))}
    </div>
  );

  const cards = (
    <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${phone && tab !== "cards" ? "hidden" : ""}`}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        {proto ? (
          <div className="min-w-0 truncate font-mono text-sm tabular-nums" title={`The code uses the prototype's name, "${setup.systemName}", without spaces`}>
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
        <div className="ml-auto flex gap-2">
          <button type="button" className="btn h-8 justify-center text-xs" onClick={resetAll} disabled={!!busy || (!state.ids.length && !Object.keys(texts).length)}>
            Reset all
          </button>
          <button type="button" className="btn h-8 justify-center text-xs" onClick={suggest} disabled={!!busy}>
            <Icon name="spark" className="h-3.5 w-3.5" />
            {busy === "suggest" ? (suggestNote ?? "Suggesting…") : "Suggest"}
          </button>
          {!proto && (
            <button
              type="button"
              className="btn h-8 justify-center text-xs"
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
        {!proto && !number && <p className="w-full text-xs text-rose-500">Name this system by its number (300, 200…) to number its parts.</p>}
      </div>
      <div
        ref={setList}
        // A tap on empty space drops the picks and the pressed section (Harel, 2026-12-22).
        onClick={(e) => {
          if (moved.current || (e.target as Element).closest("[data-name-card], [data-head-key], [data-other], button, input, label, a")) return;
          setFocus(null);
        }}
        className="relative min-h-0 flex-1 overflow-y-auto pb-1 select-none"
      >
        {sections}
        <p className="px-3 py-3 text-xs text-subtle">
          {state.ids.length
            ? proto
              ? "Tap parts in the 3D view or under Other parts to add and pick them; tap a picked one to open it. Drag cards to move them (picked ones together)."
              : "Tap parts in the 3D view or under Other parts to add and pick them; tap a picked one to open it. Drag cards (picked ones together) or a group's head to move them. Ctrl + wheel sizes the cards."
            : "Tap parts in the 3D view or under Other parts, in order, or press Suggest."}
        </p>
        {otherList}
      </div>
      <div className="shrink-0 space-y-1.5 border-t border-line px-3 py-2">
        {(changes.length > 0 || clashes > 0) && (
          <p className={`text-xs tabular-nums ${clashes ? "text-rose-500" : "text-muted"}`}>
            {clashes ? `${clashes} parts share a number.` : `✓ renames ${changes.length} part${changes.length === 1 ? "" : "s"} in OrbitParts.`}
          </p>
        )}
        <RenameInOnshape parts={waiting} label />
      </div>
    </div>
  );

  return (
    <>
      {/* Dims the page; the window closes only by ✕ or Esc, so a stray tap keeps the work open. */}
      <div aria-hidden className="fixed inset-0 z-[45] bg-black/55" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Naming"
        onPointerDownCapture={(e) => {
          lastPointer.current = e.pointerType;
          moved.current = false;
        }}
        // Over the window, its own menu instead of the browser's and the BOM's (Harel, 2026-12-21):
        // on a card or a tile, on a section's head, else on the picked cards. Text fields keep the
        // browser's (paste). A finger's long press is handled by the card itself, as a drag that
        // didn't move.
        onContextMenu={(e) => {
          const target = e.target as Element;
          e.stopPropagation();
          if (target.closest("input, textarea")) return;
          e.preventDefault();
          if (dragRef.current || lastPointer.current === "touch" || target.closest("[role=menu]")) return;
          const partEl = target.closest<HTMLElement>("[data-name-card], [data-other]");
          if (partEl) return openCardMenu(e.clientX, e.clientY, partEl.dataset.part!);
          const headEl = target.closest<HTMLElement>("[data-head-key]");
          if (headEl) return openSectionMenu(e.clientX, e.clientY, headEl.dataset.headKey!, headEl.dataset.code!);
          if (pickedRef.current.length) setMenu({ x: e.clientX, y: e.clientY, ids: pickedRef.current });
        }}
        // Over everything, the side columns too; the page's 3D view docks above it (z-46).
        className={`fixed z-[45] flex flex-col overflow-hidden bg-surface shadow-2xl ${phone ? "inset-0" : "inset-3 rounded-xl border border-line-strong lg:inset-5"}`}
      >
        {header}
        <div ref={bodyRef} className="flex min-h-0 flex-1">
          {/* The page's 3D view sits over this pane (RobotViewer, docked). */}
          {dock3d && <div ref={slotRef} aria-hidden className="h-full shrink-0 bg-raised/40" style={{ width: phone ? "100%" : `${split * 100}%` }} />}
          {hasViewer && !phone && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Drag to resize the 3D view"
              title="Drag to resize the 3D view (double-click to reset)"
              onPointerDown={dragSplit}
              onDoubleClick={() => saveSplit(SPLIT_DEFAULT)}
              className="group relative w-1.5 shrink-0 cursor-col-resize bg-line hover:bg-accent/60"
            >
              <span className="absolute inset-y-0 -left-1.5 -right-1.5" />
            </div>
          )}
          {cards}
        </div>
        {menu && <PopupMenu x={menu.x} y={menu.y} label="Naming" title={menuTitle(menu)} groups={"section" in menu ? sectionItems(menu.section) : partItems(menu.ids, true)} onClose={closeMenu} />}
      </aside>
    </>
  );
}

// A short field typed over (a number, a section's digits): what's typed shows as typed ("0", "05")
// until the field is left (or Enter), which commits it; Esc puts it back. `onLive`: each keystroke.
function TypedInput({ label, value, max, title, className, onLive, onCommit }: { label: string; value: string; max: number; title: string; className: string; onLive?: (v: string) => void; onCommit: (v: string) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  const undo = useRef<string | null>(null);
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      value={typing ?? value}
      title={title}
      onFocus={(e) => {
        setTyping(e.target.value);
        undo.current = e.target.value;
        e.target.select();
      }}
      onChange={(e) => {
        const v = e.target.value.replace(/\D/g, "").slice(0, max);
        setTyping(v);
        onLive?.(v);
      }}
      onKeyDown={(e) => {
        // Without its keypress, so the Enter doesn't also answer the confirm the commit may open.
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape" && undo.current !== null) {
          e.preventDefault();
          e.stopPropagation();
          onLive?.(undo.current);
          setTyping(undo.current);
          undo.current = null;
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const v = typing;
        const was = undo.current;
        setTyping(null);
        undo.current = null;
        if (v !== null && was !== null && v !== was) onCommit(v);
      }}
      className={className}
    />
  );
}

// The copy of a card or a section's head that follows the pointer while it's dragged, held at the
// spot it was grabbed by, like dragging anywhere else (Harel, 2026-12-19). It tilts and grows
// around that spot, so the spot stays exactly under the pointer (Harel, 2026-12-22: "the shadow
// doesn't follow it perfectly").
type Ghost = { move: (x: number, y: number) => void; remove: () => void };
function liftGhost(source: HTMLElement, grabX: number, grabY: number, count = 1): Ghost {
  const r = source.getBoundingClientRect();
  const tilt = r.width > 260 ? 0.4 : 1.5; // a long section head barely tilts
  const dx = grabX - r.left;
  const dy = grabY - r.top;
  const copy = source.cloneNode(true) as HTMLElement;
  // Not a drop target itself (elementFromPoint looks through it) and never a box-select start.
  const marks = ["data-name-card", "data-name-section", "data-name-group", "data-name-sub", "data-name-loose", "data-head-key", "data-other", "data-part"];
  for (const el of [copy, ...copy.querySelectorAll<HTMLElement>(marks.map((m) => `[${m}]`).join(","))]) for (const a of marks) el.removeAttribute(a);
  Object.assign(copy.style, {
    position: "fixed",
    left: "0",
    top: "0",
    width: `${r.width}px`,
    height: `${r.height}px`,
    overflow: "hidden",
    margin: "0",
    zIndex: "60",
    pointerEvents: "none",
    opacity: "0.92",
    boxShadow: "0 12px 28px rgb(0 0 0 / 0.45)",
    borderRadius: "0.375rem",
    background: "var(--color-surface)",
    cursor: "grabbing",
    transformOrigin: `${dx}px ${dy}px`,
    willChange: "transform",
    transition: "none",
    animation: "none",
  });
  copy.setAttribute("aria-hidden", "true");
  // Several picked cards ride along: their count on the lifted one.
  if (count > 1) {
    const badge = document.createElement("span");
    badge.textContent = String(count);
    Object.assign(badge.style, { position: "absolute", top: "-0.5rem", right: "-0.5rem", minWidth: "1.5rem", height: "1.5rem", padding: "0 0.375rem", borderRadius: "9999px", background: "var(--color-accent)", color: "#fff", fontSize: "0.75rem", fontWeight: "700", display: "flex", alignItems: "center", justifyContent: "center" });
    copy.style.overflow = "visible";
    copy.appendChild(badge);
  }
  // Inside the window, so its colours and fonts are the window's.
  (source.closest("aside") ?? document.body).appendChild(copy);
  return {
    move: (x, y) => {
      // Lifted: a little bigger and tilted, around the grabbed spot.
      copy.style.transform = `translate(${x - dx}px, ${y - dy}px) rotate(${tilt}deg) scale(1.04)`;
    },
    remove: () => copy.remove(),
  };
}
