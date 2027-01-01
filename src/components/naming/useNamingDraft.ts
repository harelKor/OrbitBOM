"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { partTitle, type CardPart } from "@/components/bom/types";
import { draftFromCodes, guessSystemNumber, parseCode, parsePrototypeCode, placeDraft, prototypeDraftFromCodes, prototypeTextOf, prototypeToken, systemDigit, textOf, type NamingDraft } from "@/lib/naming/code";
import { allIds, insertParts, LOOSE, removeParts, sectionParts, type SectionKey } from "@/lib/naming/draft";
import { closeness, homeSection, type Closeness } from "@/lib/naming/home";
import { openNaming, toKeep, type Kept, type Naming } from "@/lib/naming/kept";
import type { NamingInput } from "@/lib/naming/suggest";
import { NAMING_GRAPH_EVENT, type NamingGraphDetail } from "@/components/dashboard/modelEvents";

// The naming window's state, apart from the window itself (NamingPanel.tsx, a big file loaded the
// first time it opens): the system page needs this part from the start.

// `prototype`: a Prototypes entry's prototype (Harel, 2026-12-20): its codes are simpler,
// 1690-<yy>-<prototype name>-<nn>, no letter, no groups.
export type NamingSetup = { systemId: string; year: number; systemName: string; prototype?: boolean };

const storeKey = (systemId: string) => `orbit-naming:${systemId}`;
// What the 3D view lights orange: the picked cards, or a section's parts.
export type Focus = { parts: string[] } | { section: SectionKey } | null;
const namesOf = (parts: CardPart[]) => Object.fromEntries(parts.map((p) => [p.id, partTitle(p)]));

// The name a part had before it got a code: the words beside its code, from Onshape's name first.
export const originalName = (p: CardPart, prototype = false) => {
  const words = prototype ? prototypeTextOf : textOf;
  return words(p.onshapeName) || words(p.displayName) || null;
};

// What the parts' own codes give. Numbers that don't follow on from their place, and words beside the
// codes, stay as they are.
function fromCodes(parts: CardPart[], setup: NamingSetup, number: number | null): Naming {
  const named = parts.map((p) => ({ id: p.id, name: partTitle(p) }));
  const proto = !!setup.prototype;
  const draft = proto ? prototypeDraftFromCodes(named, prototypeToken(setup.systemName)) : number ? draftFromCodes(named, number) : { loose: [], groups: [] };
  const byId = new Map(named.map((p) => [p.id, p.name]));
  const nums: Record<string, number> = {};
  const texts: Record<string, string> = {};
  for (const p of placeDraft(draft)) {
    const name = byId.get(p.partId);
    const c = proto ? parsePrototypeCode(name) : parseCode(name);
    if (c && c.n !== p.n) nums[p.partId] = c.n;
    const words = proto ? prototypeTextOf(name) : textOf(name);
    if (words) texts[p.partId] = words;
  }
  return { draft, letters: {}, nums, texts };
}

// Asks the page's 3D view (RobotViewer) for the graph; undefined when there's no 3D view.
export function askGraph(partIds: string[], progress: (text: string) => void): Promise<NamingInput | null | undefined> {
  return new Promise((resolve) => {
    const detail: NamingGraphDetail = { partIds, taken: false, resolve, progress };
    window.dispatchEvent(new CustomEvent<NamingGraphDetail>(NAMING_GRAPH_EVENT, { detail }));
    if (!detail.taken) resolve(undefined);
  });
}

// The panel's state, kept in BomView so the page's taps reach it.
export function useNamingDraft(parts: CardPart[], setup: NamingSetup | undefined, open: boolean) {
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
  // "What's left" → Name (Harel, 2026-12-31): the parts to name, in the window and picked when it opens.
  const opensWith = useRef<string[]>([]);
  // What the window opened from (`start`, with the parts' names then), and a kept draft set aside
  // because they were renamed since.
  const [base, setBase] = useState<{ systemId: string; start: Naming; from: Record<string, string> } | null>(null);
  const [aside, setAside] = useState<Naming | null>(null);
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
    const names = namesOf(parts);
    const wanted = opensWith.current.filter((id) => id in names);
    opensWith.current = [];
    // Joined to what it opens from, so opening it alone leaves no draft to keep.
    const withWanted = (n: Naming): Naming => {
      const has = new Set(allIds(n.draft));
      const extra = wanted.filter((id) => !has.has(id));
      return extra.length ? { ...n, draft: insertParts(n.draft, LOOSE, extra) } : n;
    };
    const start = withWanted(fromCodes(parts, setup, number));
    const { open: opened, aside: older } = openNaming(kept, start, names);
    const now = withWanted(opened);
    setDraft(now.draft);
    setLetters(now.letters);
    setNums(now.nums);
    setTexts(now.texts);
    setBase({ systemId: setup.systemId, start, from: names });
    setAside(older);
    setActive(LOOSE);
    setFocus(wanted.length ? { parts: wanted } : null);
  }, [open, setup, parts, number]);
  useEffect(() => {
    if (!open || !setup || base?.systemId !== setup.systemId) return;
    const keep = toKeep({ draft, letters, nums, texts }, base.start, base.from, aside);
    try {
      if (keep) localStorage.setItem(storeKey(setup.systemId), JSON.stringify(keep));
      else localStorage.removeItem(storeKey(setup.systemId));
    } catch {}
  }, [open, setup, base, aside, draft, letters, nums, texts]);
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
    opensWith: (list: string[]) => void (opensWith.current = list),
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
    aside,
    // The draft that was set aside, over the names as they are now; or thrown away.
    restore: () => {
      if (!aside) return;
      setDraft(aside.draft);
      setLetters(aside.letters);
      setNums(aside.nums);
      setTexts(aside.texts);
      setFocus(null);
      setActive(LOOSE);
      setBase((b) => b && { ...b, from: namesOf(parts) });
      setAside(null);
    },
    discardAside: () => setAside(null),
    // Every part's name as the draft knows it, so Apply can tell one a colleague changed since.
    from: base?.from,
    // Renamed apart from the draft (one part typed by hand inside Onshape): only what it knows they're called.
    renamed: (names: { id: string; name: string }[]) => setBase((b) => b && { ...b, from: { ...b.from, ...Object.fromEntries(names.map((n) => [n.id, n.name])) } }),
    // Applied: the parts have these names now, so nothing is left to keep.
    applied: (names: { id: string; name: string }[]) => {
      setBase((b) => b && { ...b, start: { draft, letters, nums, texts }, from: { ...b.from, ...Object.fromEntries(names.map((n) => [n.id, n.name])) } });
      setAside(null);
    },
  };
}
export type NamingState = ReturnType<typeof useNamingDraft>;
