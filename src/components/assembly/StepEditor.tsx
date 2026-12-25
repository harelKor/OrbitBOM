"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { saveAssemblyStep } from "@/app/(app)/robots/[robotId]/assembly/actions";
import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Dialog } from "@/components/Dialog";
import { Checkbox } from "@/components/ui/Checkbox";
import { toast } from "@/components/ui/Toaster";
import { ROBOT, subColor, systemColor, type Place } from "@/lib/assembly/groups";
import { byPart, copiesIn, copyItem, countOf, dropAll, forCopy, itemKey, splitModel, toggleAll, toggleCopy } from "@/lib/assembly/copies";
import { LoadFailed } from "@/components/dashboard/LoadFailed";
import { earlierKeys, earlierPieces, piecesModel, stepKeys, stepRefsOf, stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { NEW_PART, OLD_PART, REST_PART } from "./colors";
import { PartSearch, Thumb } from "./PartSearch";
import { StepCanvas } from "./StepCanvas";
import { safeAction } from "@/lib/safeAction";

export type EditorTarget = { kind: "step" | "sub" | "system"; step?: AssemblyStep; before?: string };

// Writing a step (CAD): set up the 3D, tap the parts this step adds (or tick them in the list),
// write a title and a few words. Saving keeps the camera and a still of the step as builders see it
// (the parts it doesn't use left out). A sub-assembly step is the sub-assembly itself (Harel,
// 2026-12-20): its name and the parts in it, picked like a step's; a system step (the robot's
// column) picks one of the robot's systems.
export function StepEditor({
  robotId,
  book,
  data,
  place,
  list,
  model,
  onReload,
  target,
  onClose,
}: {
  robotId: string;
  book: Book;
  data: AssemblyData;
  place: Place;
  list: AssemblyStep[];
  model: ViewerModel | null | undefined;
  onReload?: () => void; // set when the model couldn't be fetched
  target: EditorTarget;
  onClose: () => void;
}) {
  const step = target.step;
  // A system step stands for a whole system; a sub-assembly step picks the sub-assembly's parts.
  const isSub = target.kind === "system";
  const asSub = target.kind === "sub";
  const subCode = asSub ? (step?.subRef ?? null) : null;
  const options = useMemo(() => (target.kind === "system" ? book.systems.map((s, i) => ({ id: s.id, name: s.name, color: systemColor(i), keys: s.keys })) : []), [target.kind, book]);
  const placed = new Set(list.flatMap((s) => (s.id === step?.id ? [] : s.kind === "system" && s.systemRef ? [s.systemRef] : [])));
  const [subRef, setSubRef] = useState<string | null>(step?.systemRef ?? options.find((x) => !placed.has(x.id))?.id ?? options[0]?.id ?? null);
  const picked1 = useMemo(() => options.find((x) => x.id === subRef), [options, subRef]);
  const [title, setTitle] = useState(step?.title ?? "");
  const [subName, setSubName] = useState(() => (subCode && place.systemId ? book.subName(place.systemId, subCode) : ""));
  const [body, setBody] = useState(step?.body ?? "");
  const [critical, setCritical] = useState(step?.critical ?? false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(step?.kind === "step" ? step.partKeys : subCode && place.systemId ? book.keys({ systemId: place.systemId, sub: subCode }) : []));
  const [busy, setBusy] = useState(false);
  const [tools, setTools] = useState<SceneTools | null>(null);
  const area = useRef<HTMLDivElement>(null);

  // Where the step sits: the steps before it give the parts already on.
  const index = step ? list.indexOf(step) : target.before ? Math.max(0, list.findIndex((s) => s.id === target.before)) : list.length;
  const before = useMemo(() => earlierKeys(book, list, index), [book, list, index]);
  const subKeys = useMemo(() => (isSub && picked1 ? picked1.keys : []), [isSub, picked1]);
  const own = useMemo(() => (isSub ? subKeys : [...picked]), [isSub, subKeys, picked]);
  // The view holds the whole system (only its own copies), so picking parts never builds a new
  // model: that reloaded the 3D on every pick (Harel, 2026-11-11). Parts the step doesn't use are
  // see-through, and left out of the still.
  const systemKeys = useMemo(() => book.keys(place.systemId ? { systemId: place.systemId, sub: null } : ROBOT), [book, place.systemId]);

  // Earlier steps brought in whole, each drawn in one colour (Harel, 2026-11-10).
  // A ref to a step deleted since is dropped, so it can't block the save (ASM-4).
  const [refs, setRefs] = useState<string[]>(() => (step?.stepRefs ?? []).filter((id) => list.some((s) => s.id === id)));
  const earlier = list.slice(0, index).filter((s) => s.id !== step?.id);
  const refInfo = useMemo(() => stepRefsOf(book, list, { ...(step ?? list[0]), id: step?.id ?? "new", stepRefs: refs }), [book, list, step, refs]);
  const toggleRef = (id: string) => setRefs((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]));

  const allKeys = useMemo(() => [...new Set(isSub ? [...before, ...subKeys] : [...before, ...systemKeys])], [isSub, before, subKeys, systemKeys]);
  // The robot's column: earlier system steps from their own systems' copies, a picked system from
  // its own. Every copy is a part of its own here (copies.ts), so one screw of many can be picked.
  const shown = useMemo(() => {
    if (!model) return null;
    if (place.systemId) return splitModel(piecesModel(model, [{ keys: allKeys, systemId: place.systemId }]));
    return splitModel(piecesModel(model, [...earlierPieces(book, list, index), target.kind === "system" ? { keys: subKeys, systemId: subRef } : { keys: systemKeys, systemId: null }]));
  }, [model, allKeys, place.systemId, book, list, index, target.kind, subKeys, subRef, systemKeys]);
  // The copies of each part this step can take (none without a 3D model: then only whole parts).
  const copies = useMemo(() => (model ? copiesIn(model, place.systemId) : new Map<string, string[]>()), [model, place.systemId]);
  const ownSet = useMemo(() => new Set(own), [own]);
  const beforeSet = useMemo(() => new Set(before), [before]);
  const has = (set: ReadonlySet<string>, c: string) => set.has(c) || set.has(itemKey(c));
  // Each copy drawn: this step's, an earlier step's, or not used here (see-through).
  const allCopies = useMemo(() => (shown?.placements ?? []).map((p) => p.k), [shown]);
  const restCopies = useMemo(() => (isSub ? [] : allCopies.filter((c) => !has(ownSet, c) && !has(beforeSet, c))), [isSub, allCopies, ownSet, beforeSet]);
  const colors = useMemo(() => {
    const m = new Map<string, string>();
    const refOf = new Map<string, string>();
    for (const r of refInfo) for (const k of r.keys) refOf.set(k, r.color);
    const mine = isSub && picked1 ? picked1.color : subCode ? subColor(subCode) : NEW_PART;
    for (const c of allCopies) m.set(c, has(ownSet, c) ? mine : (forCopy(refOf, c) ?? (has(beforeSet, c) ? OLD_PART : REST_PART)));
    return m;
  }, [allCopies, refInfo, ownSet, beforeSet, isSub, picked1, subCode]);
  // Unused copies of this column stay see-through, so the new ones are easy to find and tap; the
  // rest of the system (other sub-assemblies' copies) is hidden until the search picks one of them.
  const near = useMemo(() => {
    if (place.sub || !place.systemId) return new Set(allCopies);
    return new Set(allCopies.filter((c) => {
      const sub = forCopy(book.subOfKey, c);
      return !sub || has(beforeSet, c) || (!!subCode && sub.sub === subCode);
    }));
  }, [allCopies, place, book, beforeSet, subCode]);
  const applyView = useCallback(
    (t: SceneTools) => {
      t.showAll();
      for (const c of restCopies) if (!near.has(c)) t.hideKey(c);
      t.setClear(allCopies, false);
      t.setClear(restCopies, true);
    },
    [restCopies, near, allCopies],
  );
  useEffect(() => {
    if (tools) applyView(tools);
  }, [tools, applyView]);

  // Which step here already uses each item: a copy shows it on hover, the list counts them, so a
  // screw isn't put in two steps (Harel, 2026-12-21).
  const usedIn = useMemo(() => {
    const m = new Map<string, number>();
    list.forEach((s, i) => s.id !== step?.id && stepKeys(book, s).forEach((k) => !m.has(k) && m.set(k, i + 1)));
    return m;
  }, [list, step, book]);
  const partByKey = useMemo(() => new Map(data.parts.map((p) => [p.key, p])), [data.parts]);
  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of allCopies) {
      const n = forCopy(usedIn, c);
      m.set(c, `${partByKey.get(itemKey(c))?.name ?? ""}${n ? ` · step ${n}` : ""}`);
    }
    return m;
  }, [allCopies, usedIn, partByKey]);
  // Shift-click takes every copy of the part.
  const shift = useRef(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => (shift.current = e.shiftKey);
    window.addEventListener("keydown", on);
    window.addEventListener("keyup", on);
    return () => {
      window.removeEventListener("keydown", on);
      window.removeEventListener("keyup", on);
    };
  }, []);
  const toggleWhole = (key: string) => setPicked((p) => toggleAll(p, key));
  const onPick = (c: string | null) => {
    // Parts from earlier steps may join this one too (Harel, 2026-11-10).
    if (!c || isSub) return;
    const key = itemKey(c);
    setPicked((p) => (shift.current ? toggleAll(p, key) : toggleCopy(p, c, copies.get(key) ?? [])));
  };
  // The list's "+1": the next copy no step here has yet (else any not picked).
  const addOne = (key: string) =>
    setPicked((p) => {
      const all = copies.get(key) ?? [];
      const free = all.map((o) => copyItem(key, o)).filter((c) => !has(p, c));
      const next = free.find((c) => !forCopy(usedIn, c)) ?? free[0];
      return next ? toggleCopy(p, next, all) : p;
    });
  const counts = (key: string) => {
    const all = copies.get(key) ?? [];
    return { total: all.length, picked: countOf(picked, key, all.length), used: all.filter((o) => forCopy(usedIn, copyItem(key, o))).length };
  };
  // The robot's column: every part of the robot, once per key.
  const systemParts = useMemo(() => {
    const mine = place.systemId ? data.parts.filter((p) => p.systemId === place.systemId) : data.parts;
    return [...new Map(mine.map((p) => [p.key, p])).values()];
  }, [data.parts, place.systemId]);
  const chosen = byPart(picked).flatMap(({ key, copies: n }) => (partByKey.get(key) ? [{ p: partByKey.get(key)!, n }] : []));

  const save = async () => {
    if (isSub && !subRef) return toast("Pick a system.", true);
    if (asSub && !subName.trim()) return toast("Give the sub-assembly a name.", true);
    if (target.kind === "step" && !title.trim()) return toast("Give the step a title.", true);
    setBusy(true);
    const camera = tools?.pose() ?? step?.camera ?? null;
    let imageKey = step?.imageKey ?? null;
    if (tools && area.current) {
      // The still: as builders see it, without the parts it doesn't use.
      restCopies.forEach((c) => tools.hideKey(c));
      const bg = getComputedStyle(area.current).backgroundColor;
      const shot = tools.snapshot({ x: 0, y: 0, w: area.current.clientWidth, h: area.current.clientHeight }, bg);
      applyView(tools);
      const uploaded = shot && (await uploadStill(shot.dataUrl));
      if (uploaded) imageKey = uploaded;
    }
    const r = await safeAction(() => saveAssemblyStep(robotId, {
      id: step?.id ?? null,
      systemId: place.systemId,
      subCode: place.sub,
      kind: target.kind,
      subRef: subCode,
      systemRef: target.kind === "system" ? subRef : null,
      sub: asSub ? { name: subName.trim(), partKeys: [...picked] } : undefined,
      title: asSub ? "" : title.trim(),
      body,
      critical,
      partKeys: target.kind === "step" ? [...picked] : [],
      stepRefs: refs,
      camera,
      imageKey,
      before: step ? null : (target.before ?? null),
    }));
    setBusy(false);
    if (r.error) return toast(r.error, true);
    // The action's reply already carries the page drawn again (it revalidates).
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={asSub ? (step ? "Edit sub-assembly" : "New sub-assembly") : step ? "Edit step" : target.kind === "system" ? "New system step" : "New step"} width="w-[min(75rem,96vw)]">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div>
          <div ref={area} className="relative aspect-[4/3] overflow-hidden rounded-md border border-line bg-surface">
            {shown ? (
              <StepCanvas model={shown} colors={colors} camera={step?.camera} names={names} onPick={onPick} onTools={setTools} />
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">{onReload ? <LoadFailed onRetry={onReload} /> : model === null ? "No 3D model yet: the step saves without a view." : "Loading the 3D view…"}</div>
            )}
          </div>
          <p className="mt-1.5 text-xs text-subtle">
            {isSub
              ? "Turn the view the way builders should see the system; Save keeps it."
              : asSub
                ? "Tap the parts that make up this sub-assembly (a part in another sub-assembly moves here). Turn the view the way builders should see it; Save keeps it."
                : "Tap parts to add them to this step (orange). Grey: from earlier steps. Turn the view the way builders should see it; Save keeps it."}
          </p>
        </div>
        <div className="space-y-3">
          {isSub && (
            <label className="block">
              <span className="label">System</span>
              <select className="input mt-1 w-full" value={subRef ?? ""} onChange={(e) => setSubRef(e.target.value)}>
                {options.map((x) => (
                  // A name alone is left as typed in Hebrew mode; with its note, "{x} (already placed)" keeps it.
                  <option key={x.id} value={x.id} translate={placed.has(x.id) ? undefined : "no"}>
                    {x.name}
                    {placed.has(x.id) ? " (already placed)" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          {asSub ? (
            <label className="block">
              <span className="label">Sub-assembly name</span>
              <input className="input mt-1 w-full" value={subName} onChange={(e) => setSubName(e.target.value)} maxLength={80} placeholder="Gearbox" autoFocus />
            </label>
          ) : (
            <label className="block">
              <span className="label">Title{isSub ? " (optional)" : ""}</span>
              <input className="input mt-1 w-full" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={isSub && picked1 ? picked1.name : "Press bearings into the side plates"} autoFocus />
            </label>
          )}
          <label className="block">
            <span className="label">What to do</span>
            <textarea className="input mt-1 min-h-28 w-full" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} placeholder="Short and clear: order, orientation, torque, Loctite…" />
          </label>
          <Checkbox checked={critical} onChange={setCritical}>
            <span className="font-semibold text-rose-600">⚠ Critical step</span>
          </Checkbox>
          {!isSub && (
            <div>
              <p className="label mb-1">
                {asSub ? "Parts in this sub-assembly" : "Parts in this step"} <span className="text-subtle tabular-nums">· {chosen.length}</span>
              </p>
              <PartSearch parts={systemParts} picked={picked} usedIn={usedIn} onToggle={toggleWhole} onOne={addOne} counts={counts} />
              {chosen.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {chosen.map(({ p, n }) => (
                    <li key={p.key} className="flex max-w-full items-center gap-1.5 rounded-md border border-line bg-raised py-0.5 pr-1 pl-0.5 text-sm">
                      <Thumb url={p.thumbUrl} small />
                      <span translate="no" className="min-w-0 truncate">{p.name}</span>
                      {/* Single copies: how many of all; the whole part: every copy. */}
                      <span className="shrink-0 text-xs text-fg-2 tabular-nums">{n === null ? `all ×${copies.get(p.key)?.length || p.qty}` : `×${n} of ${copies.get(p.key)?.length ?? p.qty}`}</span>
                      {p.cots && <span className="shrink-0 rounded bg-amber-500/15 px-1 text-[0.625rem] font-bold text-amber-600">COTS</span>}
                      <button onClick={() => setPicked((x) => dropAll(x, p.key))} className="press flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted hover:bg-surface hover:text-fg" aria-label={`Remove ${p.name}`}>
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-1.5 text-xs text-subtle">Or tap parts in the 3D: a tap takes that one copy, Shift-click every copy.</p>
            </div>
          )}
          {earlier.length > 0 && (
            <div>
              <p className="label mb-1">Bring in earlier steps</p>
              <ul className="flex flex-wrap gap-1.5">
                {earlier.map((e) => {
                  const r = refInfo.find((x) => x.step.id === e.id);
                  const n = list.indexOf(e) + 1;
                  return (
                    <li key={e.id}>
                      <button
                        onClick={() => toggleRef(e.id)}
                        aria-pressed={!!r}
                        className={`press flex max-w-64 items-center gap-1.5 rounded-md border px-2 py-1 text-sm pointer-coarse:min-h-10 ${r ? "border-transparent bg-raised font-semibold" : "border-line text-fg-2 hover:bg-raised"}`}
                        title="Bring the whole step in, drawn in one colour"
                      >
                        <span className="h-3 w-3 shrink-0 rounded-sm border border-line" style={r ? { background: r.color, borderColor: r.color } : undefined} />
                        <span className="shrink-0 tabular-nums">Step {n}</span>
                        <span className="min-w-0 truncate">{stepTitle(book, e)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button className="btn h-10 px-4" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className="btn-primary h-10 px-5" onClick={save} disabled={busy}>
              {busy ? "Saving…" : "Save step"}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

// The still, made smaller (about 960 px wide) and uploaded; null when storage isn't set up or it fails.
async function uploadStill(dataUrl: string): Promise<string | null> {
  try {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const k = Math.min(1, 960 / img.width);
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.82));
    if (!blob) return null;
    const form = new FormData();
    form.append("file", blob, "still.jpg");
    const res = await fetch("/api/assembly-stills", { method: "POST", body: form });
    const r = (await res.json().catch(() => ({}))) as { path?: string };
    return res.ok && r.path ? r.path : null;
  } catch {
    return null;
  }
}
