"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { saveApartSteps } from "@/app/(app)/robots/[robotId]/assembly/actions";
import { LoadFailed } from "@/components/dashboard/LoadFailed";
import { ModelCanvas, type SceneTools, type ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Dialog } from "@/components/Dialog";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { useStoredChoice } from "@/components/ui/useStoredChoice";
import type { PageMenu } from "@/components/viewer/ContextMenu";
import { turnRound, withRest, type Box } from "@/lib/assembly/apart";
import { copiesIn, itemKey, splitModel } from "@/lib/assembly/copies";
import { partFinder } from "@/lib/assembly/copySizes";
import type { Place } from "@/lib/assembly/groups";
import type { V3 } from "@/lib/assembly/guide";
import { piecesModel, stepKeys, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { safeAction } from "@/lib/safeAction";
import { ApartBar } from "./ApartBar";
import { ApartList } from "./ApartList";
import { keepWork } from "./kept";
import { useApart } from "./useApart";

const COLORS = new Map<string, string>(); // every part in its own colour
const noop = () => {};
const nothing: readonly string[] = [];

// "Take it apart" (Harel, 2026-12-29): the finished system in 3D, a member pulls its parts off one by one,
// and what came off, turned round, is written as its assembly steps (drafts, approved on the page).
export function TakeApart({ robotId, title, book, data, place, list, model, onReload, onClose }: { robotId: string; title: string; book: Book; data: AssemblyData; place: Place & { systemId: string }; list: AssemblyStep[]; model: ViewerModel | null | undefined; onReload?: () => void; onClose: (firstStep?: string) => void }) {
  const { systemId, sub: subCode } = place;
  const copies = useMemo(() => (model ? copiesIn(model, systemId) : new Map<string, string[]>()), [model, systemId]);
  const find = useMemo(() => partFinder(data), [data]);
  // A bought part's name can hold all of its shop's words; a copy not on the BOM any more says so.
  const nameOf = useCallback((c: string) => find(c)?.name ?? "Part", [find]);
  const shown = useMemo(() => {
    if (!model) return null;
    // Nothing moves by its mates here: a drag turns the view, a tap takes a part off.
    return { ...splitModel(piecesModel(model, [{ keys: book.keys(place), systemId }])), joints: undefined, relations: undefined } as ViewerModel;
  }, [model, book, place, systemId]);
  // What isn't in a step yet can come off; the rest stays, seen through.
  const { offered, fixed } = useMemo(() => {
    const written = new Set(list.flatMap((s) => stepKeys(book, s)));
    const offered = new Set<string>();
    const fixed: string[] = [];
    for (const { k } of shown?.placements ?? []) {
      const inSub = !subCode && (book.subOfKey.has(k) || book.subOfKey.has(itemKey(k)));
      if (inSub || written.has(k) || written.has(itemKey(k))) fixed.push(k);
      else offered.add(k);
    }
    return { offered, fixed };
  }, [shown, list, book, subCode]);
  const names = useMemo(() => new Map((shown?.placements ?? []).map((p) => [p.k, nameOf(p.k)])), [shown, nameOf]);

  const [tools, setTools] = useState<SceneTools | null>(null);
  const [each, setEach] = useStoredChoice("assembly-apart-each", ["on", "off"] as const, "off");
  const [several, setSeveral] = useState(false); // taps add to the picked parts (a tablet has no Shift)
  const apart = useApart({ robotId, place, tools, offered, fixed, nameOf, alone: each === "on", setAlone: (on) => setEach(on ? "on" : "off") });
  const { ask, pick, left, ready, begin, yes, drop, toggle, undo, ahead } = apart;

  useEffect(() => {
    if (!tools) return;
    tools.setClear(fixed, true);
    tools.apartThrough(fixed);
  }, [tools, fixed]);

  const shift = useRef(false);
  const resting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isFixed = useMemo(() => new Set(fixed), [fixed]);
  const tap = useCallback(
    (key: string | null) => {
      if (!key) return drop();
      if (isFixed.has(key)) return toast("That part is in a step already.");
      if (!left.has(key)) return;
      if (shift.current || several) return toggle([...(ask && !ask.sub ? ask.parts : []), key].filter((k, i, all) => all.indexOf(k) === i), ask ? true : undefined);
      // Tapped again: yes to what was asked about it.
      if (ask && !ask.sub && ask.parts.includes(key)) return yes();
      void begin(pick.includes(key) ? pick : [key]);
    },
    [drop, isFixed, left, several, toggle, ask, yes, begin, pick],
  );
  const box = useCallback((keys: string[], off: boolean) => toggle([...(ask && !off ? ask.parts : []), ...keys], !off), [toggle, ask]);
  const hover = useCallback(
    (key: string | null) => {
      clearTimeout(resting.current);
      if (key) resting.current = setTimeout(() => ahead(key), 120);
    },
    [ahead],
  );
  const menu = useCallback<PageMenu>(
    (keys) => {
      const mine = keys.filter((k) => left.has(k));
      if (!mine.length) return [];
      const same = [...left].filter((k) => itemKey(k) === itemKey(mine[0]));
      return [
        { label: "Take it off", run: () => void begin(mine) },
        ...(mine.length === 1 && same.length > 1 ? [{ label: `Pick all ${same.length}`, run: () => toggle(same, true) }] : []),
        ...(mine.length === 1 ? [{ label: "Pick several", run: () => toggle(mine, true) }] : []),
      ];
    },
    [left, begin, toggle],
  );

  // Enter: yes; Esc: no; Ctrl+Z: Undo. Esc with nothing asked closes the window (the work is kept).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      shift.current = e.shiftKey;
      if (e.type !== "keydown" || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      const typing = !!t && ["INPUT", "TEXTAREA"].includes(t.tagName);
      if (e.key === "Escape" && (ask || pick.length || several) && !document.querySelector("[role=menu]")) {
        e.preventDefault();
        drop();
        setSeveral(false);
      } else if (typing) return;
      else if (e.key === "Enter" && t?.tagName !== "BUTTON") {
        if (ask && !ask.sub) yes();
        else if (pick.length) void begin(pick);
      } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ" && !e.shiftKey) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      clearTimeout(resting.current);
    };
  }, [ask, pick, several, drop, yes, begin, undo]);

  const [saving, setSaving] = useState(false);
  const total = apart.column.groups.length;
  const save = async () => {
    if (!tools || saving) return;
    const rest = [...offered].filter((c) => !apart.column.groups.some((g) => g.takes.some((t) => t.moves.some((m) => m.copies.includes(c)))));
    if (rest.length && !(await askConfirm({ title: rest.length === 1 ? "1 part is still on" : `${rest.length} parts are still on`, body: "They go in first, as one step. To go on taking parts off another time, close the window instead: what you did is kept on this device.", confirm: "Save the steps" }))) return;
    setSaving(true);
    const at = new Map(tools.shotCopies().map((c) => [c.key, c]));
    const boxOf = (c: string): Box | undefined => {
      const inst = at.get(c);
      if (!inst) return;
      inst.geometry.computeBoundingBox();
      const b = inst.geometry.boundingBox!.clone().applyMatrix4(inst.matrix);
      return { min: b.min.toArray().map((n) => n * 1000) as V3, max: b.max.toArray().map((n) => n * 1000) as V3 };
    };
    const steps = turnRound(withRest(apart.column, offered, "rest"), { all: copies, nameOf, boxOf });
    const r = await safeAction(() => saveApartSteps(robotId, { systemId, subCode, steps }));
    setSaving(false);
    if (r.error || !r.id) return void toast(r.error ?? "Couldn't save the steps.", true);
    keepWork(robotId, place, null);
    toast("Saved as drafts. Look at each one, then approve it.");
    onClose(r.id);
  };
  const startOver = async () => {
    if (await askConfirm({ title: "Put everything back on?", body: "The steps in this list are gone. Undo brings them back while the window is open.", confirm: "Start over", danger: true })) apart.startOver();
  };

  // What is asked about is green; what holds it, or is in its way, orange and seen through the rest.
  const lit = useMemo(() => (ask ? (ask.plan ? [...ask.plan.moves.slice(0, -1).flatMap((m) => m.copies), ...ask.plan.with, ...ask.plan.by] : ask.held) : nothing), [ask]);
  const picked = ask ? ask.parts : pick;

  return (
    <Dialog open guard fill onClose={() => !saving && onClose()} title={<><span>Take it apart</span> <span translate="no" className="font-normal text-muted">· {title}</span></>} width="w-[calc(100vw-1.5rem)] max-w-none">
      <div data-keeps-page="" className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="relative min-h-0 min-w-0 flex-1 bg-raised/40">
          {!shown ? (
            onReload ? <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted"><LoadFailed onRetry={onReload} /></div> : <p className="grid h-full place-items-center text-sm text-muted">Loading the 3D model…</p>
          ) : !offered.size ? (
            <p className="grid h-full place-items-center p-6 text-center text-sm text-muted">Every part here is in a step already.</p>
          ) : (
            <ModelCanvas model={shown} colors={COLORS} mode="build" locateKey={null} onLocated={noop} names={names} selectedKey={picked} focusKeys={lit} onPick={tap} onBox={box} onHover={hover} onTools={setTools} onHidden={noop} menu={menu} cube />
          )}
          {shown && offered.size > 0 && <ApartBar apart={apart} nameOf={nameOf} ready={ready} several={several} onSeveral={setSeveral} canGroup={!subCode && !apart.sub} />}
        </div>
        <ApartList
          apart={apart}
          nameOf={nameOf}
          before={apart.sub ? 0 : list.length}
          tools={tools}
          saving={saving}
          onSave={save}
          onStartOver={startOver}
          canSave={total > 0 && !!tools}
        />
      </div>
    </Dialog>
  );
}

