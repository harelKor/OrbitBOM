"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { partTitle, type CardPart } from "@/components/bom/types";
import { draftFromCodes, guessSystemNumber, parseCode, parsePrototypeCode, placeDraft, prototypeDraftFromCodes, prototypeTextOf, prototypeToken, systemDigit, textOf, type NamingDraft } from "@/lib/naming/code";
import { allIds, insertParts, keepKnown, LOOSE, removeParts, sectionParts, type SectionKey } from "@/lib/naming/draft";
import { closeness, homeSection, type Closeness } from "@/lib/naming/home";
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
type Kept = { draft: NamingDraft; letters?: Record<string, string>; nums?: Record<string, number>; texts?: Record<string, string> };

// The name a part had before it got a code: the words beside its code, from Onshape's name first.
export const originalName = (p: CardPart, prototype = false) => {
  const words = prototype ? prototypeTextOf : textOf;
  return words(p.onshapeName) || words(p.displayName) || null;
};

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
