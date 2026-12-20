"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Branches } from "@/components/assembly/Branches";
import { LOOSE, OLD_PART } from "@/components/assembly/colors";
import { StepCanvas } from "@/components/assembly/StepCanvas";
import { StepSlides } from "@/components/assembly/StepSlides";
import { draftOf, moveInto, SubsPanel, type SubsDraft, type SubsEditor } from "@/components/assembly/SubsPanel";
import type { ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Dialog } from "@/components/Dialog";
import { parsePlace, placeKey, ROBOT, subColor, systemColor, type Place } from "@/lib/assembly/groups";
import { childOf, makeBook, subModel, type Book } from "@/lib/assembly/view";
import type { AssemblyData } from "@/lib/data/assembly";

// The Assembly page (plan/assembly-guides.md, Harel 2026-11-10). Opens on the robot's own column
// (Harel, 2026-12-20: no page of system boxes any more): the robot works like a system, its steps
// normal steps or system steps that stand for a whole system. A system or sub-assembly opened
// (?at=<systemId>[:<code>]): its 3D on top, its steps as slides, and the branches on the right to
// jump anywhere. CAD makes a system's sub-assemblies in the Sub-assemblies panel.
export function Assembly({
  robotId,
  robotName,
  data,
  builtAt,
  canEdit,
  canTick,
  modelUrl = `/api/robots/${robotId}/model?model=bom`,
}: {
  robotId: string;
  robotName: string;
  data: AssemblyData;
  builtAt: string | null;
  canEdit: boolean;
  canTick: boolean;
  modelUrl?: string; // the /dev/assembly sandbox's made-up robot
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const book = useMemo(() => makeBook(data), [data]);
  const urlAt = useMemo(() => {
    const p = parsePlace(params.get("at"));
    const sys = p && book.systems.find((s) => s.id === p.systemId);
    return sys && (!p.sub || sys.subs.some((x) => x.code === p.sub)) ? p : ROBOT;
  }, [params, book]);
  // Set at once on a tap, then kept in step with the address (Back, links).
  const [at, setAt] = useState<Place>(urlAt);
  const [seen, setSeen] = useState(urlAt);
  if (placeKey(seen) !== placeKey(urlAt)) {
    setSeen(urlAt);
    setAt(urlAt);
  }
  const [subsEdit, setSubsEdit] = useState<{ systemId: string; draft: SubsDraft; active: string; selected: Set<string> } | null>(null);
  const go = useCallback(
    (p: Place | null, stepId?: string) => {
      const to = p ?? ROBOT;
      setAt(to);
      setSubsEdit(null);
      router.push(to.systemId ? `${pathname}?at=${placeKey(to)}${stepId ? `#step-${stepId}` : ""}` : `${pathname}${stepId ? `#step-${stepId}` : ""}`, { scroll: false });
      if (!stepId) window.scrollTo({ top: 0 });
    },
    [router, pathname],
  );

  const [model, setModel] = useState<ViewerModel | null | undefined>(builtAt ? undefined : null);
  useEffect(() => {
    if (!builtAt) return;
    let cancelled = false;
    fetch(modelUrl)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { model: ViewerModel | null } | null) => !cancelled && setModel(d?.model ?? null))
      .catch(() => !cancelled && setModel(null));
    return () => {
      cancelled = true;
    };
  }, [modelUrl, builtAt]);

  const [branches, setBranches] = useState(false);
  // A part tapped in the top 3D: the slides go to its next step.
  const [jump, setJump] = useState<{ key: string; n: number } | null>(null);
  const sys = at.systemId ? book.systems.find((s) => s.id === at.systemId) : undefined;
  const editor: SubsEditor | null = subsEdit && {
    systemId: subsEdit.systemId,
    draft: subsEdit.draft,
    setDraft: (fn) => setSubsEdit((e) => e && { ...e, draft: fn(e.draft) }),
    active: subsEdit.active,
    setActive: (code) => setSubsEdit((e) => e && { ...e, active: code }),
    selected: subsEdit.selected,
    setSelected: (s) => setSubsEdit((e) => e && { ...e, selected: s }),
  };
  const openSubs = (systemId: string) => setSubsEdit({ systemId, draft: draftOf(book, systemId), active: "", selected: new Set() });

  return (
    <div className="mx-auto w-full max-w-[100rem] space-y-4 p-3 sm:p-4">
      <TopView key={placeKey(at)} model={model} book={book} data={data} at={at} editor={editor} onPart={(key) => setJump((j) => ({ key, n: (j?.n ?? 0) + 1 }))} />
      {/* Phones: where you are, and the branches behind a button. */}
      <div className="sticky top-[var(--topbar-h)] z-20 -mx-3 flex items-center gap-2 border-b border-line bg-bg/95 px-3 py-2 backdrop-blur lg:hidden">
        <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-sm whitespace-nowrap">
          <button className={`press pointer-coarse:min-h-9 ${sys ? "text-muted hover:text-fg" : "font-semibold text-fg"}`} onClick={() => go(null)}>
            {robotName}
          </button>
          {sys && (
            <>
              <span className="text-subtle">›</span>
              <button className={`press pointer-coarse:min-h-9 ${at.sub ? "text-muted hover:text-fg" : "font-semibold text-fg"}`} onClick={() => go({ systemId: sys.id, sub: null })}>
                {sys.name}
              </button>
            </>
          )}
          {sys && at.sub && (
            <>
              <span className="text-subtle">›</span>
              <span className="font-semibold text-fg">{book.subName(sys.id, at.sub)}</span>
            </>
          )}
        </nav>
        <button className="btn h-9 shrink-0 px-3 text-sm" onClick={() => setBranches(true)}>
          Branches
        </button>
      </div>
      <Dialog open={branches} onClose={() => setBranches(false)} title="Branches" sheet compact>
        <Branches
          book={book}
          robotName={robotName}
          at={at}
          onOpen={(p) => {
            setBranches(false);
            go(p);
          }}
        />
      </Dialog>
      <div className="gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_18.75rem]">
        {editor ? (
          <SubsPanel robotId={robotId} book={book} data={data} editor={editor} onClose={() => setSubsEdit(null)} />
        ) : (
          <StepSlides
            key={placeKey(at)}
            robotId={robotId}
            robotName={robotName}
            book={book}
            data={data}
            place={at}
            model={model ?? null}
            canEdit={canEdit}
            canTick={canTick}
            onOpen={go}
            onSubs={canEdit && at.systemId ? () => openSubs(at.systemId!) : undefined}
            jump={jump}
          />
        )}
        <aside className="sticky top-[calc(var(--topbar-h)+1rem)] max-h-[calc(100vh-var(--topbar-h)-2rem)] self-start overflow-y-auto rounded-lg border border-line bg-surface p-3 max-lg:hidden">
          <Branches book={book} robotName={robotName} at={at} onOpen={go} />
        </aside>
      </div>
    </div>
  );
}

// The 3D on top: the robot coloured by system, an opened system by sub-assembly, an opened
// sub-assembly in Onshape's colours. Hovering a part lights up its system or sub-assembly; a click
// goes to the part's next step. While the Sub-assemblies panel is open, a tap or a box puts parts
// into the sub-assembly picked in the panel.
function TopView({
  model,
  book,
  data,
  at,
  editor,
  onPart,
}: {
  model: ViewerModel | null | undefined;
  book: Book;
  data: AssemblyData;
  at: Place;
  editor: SubsEditor | null;
  onPart: (key: string) => void; // a part tapped, to find its step
}) {
  const [look, setLook] = useState<"assembly" | "cad">("assembly");
  const [hover, setHover] = useState<string | null>(null); // the hovered child's place key
  const place = useMemo<Place>(() => (editor ? { systemId: editor.systemId, sub: null } : at), [editor, at]);
  const keys = useMemo(() => (place.systemId ? book.keys(place) : null), [place, book]);
  const shown = useMemo(() => (model && keys ? subModel(model, keys, place.systemId) : model), [model, keys, place.systemId]);
  const inSub = !!place.sub;
  const sysIndex = useMemo(() => new Map(book.systems.map((s, i) => [s.id, i])), [book]);
  // A part's colour group here: its system (robot), its sub-assembly (a system), none (a sub-assembly).
  const groupOf = useCallback(
    (key: string): { k: string; color: string } | null => {
      if (editor) {
        const code = editor.draft.of[key];
        return code ? { k: code, color: subColor(code) } : null;
      }
      const child = childOf(book, place, key);
      if (!child?.systemId) return null;
      return { k: placeKey(child), color: child.sub ? subColor(child.sub) : systemColor(sysIndex.get(child.systemId) ?? 0) };
    },
    [editor, book, place, sysIndex],
  );
  const colors = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of data.parts) {
      const g = groupOf(p.key);
      m.set(p.key, !g ? LOOSE : hover && g.k !== hover ? OLD_PART : g.color);
    }
    return m;
  }, [data.parts, groupOf, hover]);
  const childName = useCallback(
    (key: string) => {
      if (editor) {
        const code = editor.draft.of[key];
        return code ? (editor.draft.subs.find((x) => x.code === code)?.name ?? null) : null;
      }
      const child = childOf(book, place, key);
      if (!child?.systemId) return null;
      return child.sub ? book.subName(child.systemId, child.sub) : book.systemName(child.systemId);
    },
    [editor, book, place],
  );
  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of data.parts) {
      const c = childName(p.key);
      m.set(p.key, c ? `${c} · ${p.name}` : p.name);
    }
    return m;
  }, [data.parts, childName]);
  const onHover = useCallback((key: string | null) => setHover(key && !editor ? (groupOf(key)?.k ?? null) : null), [groupOf, editor]);
  const onPick = useCallback(
    (key: string | null) => {
      if (!key) return;
      if (editor) {
        // A part already in the picked sub-assembly comes out of it again.
        const to = editor.draft.of[key] === editor.active ? "" : editor.active;
        return editor.setDraft((d) => moveInto(d, [key], to));
      }
      onPart(key);
    },
    [editor, onPart],
  );
  const onBox = useCallback(
    (picked: string[], drop: boolean) => {
      if (!editor) return;
      const own = new Set(keys ?? []);
      editor.setDraft((d) => moveInto(d, picked.filter((k) => own.has(k)), drop ? "" : editor.active));
    },
    [editor, keys],
  );
  const hoveredName = hover && data.parts.find((p) => groupOf(p.key)?.k === hover);
  const mode = !editor && (inSub || look === "cad") ? "cad" : "status";

  return (
    <section className="relative h-[42vh] min-h-72 overflow-hidden rounded-lg border border-line bg-surface lg:h-[48vh]">
      {shown ? (
        <StepCanvas model={shown} colors={colors} mode={mode} names={names} selected={editor ? [...editor.selected] : null} onPick={onPick} onHover={onHover} onBox={editor ? onBox : undefined} />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted">
          {shown === undefined ? "Loading the 3D view…" : "The 3D view shows here once the robot's 3D model is exported (Update 3D model on the robot page)."}
        </div>
      )}
      {!inSub && !editor && (
        <div className="absolute top-3 right-3 z-10 flex rounded-md border border-line bg-surface/95 p-0.5 text-xs font-semibold shadow-sm backdrop-blur">
          {(["assembly", "cad"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setLook(v)}
              className={`press rounded px-2.5 py-1 pointer-coarse:min-h-9 ${look === v ? "bg-accent text-white" : "text-fg-2 hover:bg-raised"}`}
            >
              {v === "assembly" ? "Assembly" : "CAD colours"}
            </button>
          ))}
        </div>
      )}
      {editor && (
        <div className="pointer-events-none absolute top-3 left-3 z-10 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-md border border-line bg-surface/95 px-2.5 py-1.5 text-sm shadow-sm backdrop-blur">
          <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: editor.active ? subColor(editor.active) : LOOSE }} />
          <span className="truncate">
            Tap parts to put them in <span className="font-semibold">{editor.active ? (editor.draft.subs.find((x) => x.code === editor.active)?.name ?? "") : "no sub-assembly"}</span>
          </span>
        </div>
      )}
      {hoveredName && hover && !editor && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-2 rounded-md border border-line bg-surface/95 px-2.5 py-1.5 text-sm shadow-sm backdrop-blur">
          <span className="h-3 w-3 rounded-full" style={{ background: groupOf(hoveredName.key)?.color }} />
          <span className="font-semibold">{childName(hoveredName.key)}</span>
          <span className="text-muted">· click for its step</span>
        </div>
      )}
    </section>
  );
}
