"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { saveAssemblyStep } from "@/app/(app)/robots/[robotId]/assembly/actions";
import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Dialog } from "@/components/Dialog";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { ROBOT, subColor, systemColor, type Place } from "@/lib/assembly/groups";
import { byPart, copiesIn, covers, copyItem, countOf, dropAll, forCopy, itemKey, lostItems, splitModel, toggleAll, toggleCopy } from "@/lib/assembly/copies";
import { partFinder } from "@/lib/assembly/copySizes";
import { LoadFailed } from "@/components/dashboard/LoadFailed";
import { earlierKeys, earlierPieces, piecesModel, stepKeys, stepRefsOf, stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { NEW_PART, REST_PART } from "./colors";
import { PartSearch, Thumb } from "./PartSearch";
import { StepCanvas } from "./StepCanvas";
import { FlipEditor, PictureEditor, WordsInput, type Lang } from "./PictureEditor";
import { ShotMarks } from "./ShotMarks";
import { useMarks } from "./ShotStage";
import { uploadStill } from "./stills";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { LOOK, ALL_NEW, emptyGuide, flipScene, MAX_SHOTS, newShot, MAX_JOB, noWords, say, sceneOf, stillSig, type Scene, type StepGuide, type StepShot, type Words } from "@/lib/assembly/guide";
import { safeAction } from "@/lib/safeAction";

const COMMON_TOOLS = ["2.5 mm hex key", "3 mm hex key", "4 mm hex key", "5 mm hex key", "8 mm wrench", "10 mm wrench", "Rubber mallet", "Snap ring pliers", "Arbor press", "Cordless driver"];

const CHIP = "press rounded-md border border-line px-2 py-1 text-sm text-fg-2 hover:bg-raised pointer-coarse:min-h-10 aria-pressed:border-accent aria-pressed:bg-accent/15 aria-pressed:font-semibold aria-pressed:text-fg";

export type EditorTarget = { kind: "step" | "sub" | "system"; step?: AssemblyStep; before?: string };

// Writing a step (CAD): set up the 3D, tap the parts this step adds (or tick them in the list),
// write a title and a few words. Saving keeps the camera and a still of the step as builders see it
// (the parts it doesn't use left out). Its pictures are the tabs beside "Step" (PictureEditor.tsx,
// Harel 2026-12-25). A sub-assembly step is the sub-assembly itself (Harel,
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
  job: inJob,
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
  job?: Words | null; // the job open on the page: a new step joins it
  onClose: (saved?: string) => void; // saved: the step's id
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
  const appLang = useLang();
  const [lang, setLang] = useState<Lang>(appLang); // the language being written
  // A title written in Hebrew only is kept as both (steps.ts wants one).
  const [title, setTitle] = useState(() => ({ en: step && step.title !== step.guide?.titleHe ? step.title : "", he: step?.guide?.titleHe ?? "" }));
  const [guide, setGuide] = useState<StepGuide>(() => step?.guide ?? emptyGuide());
  const [past, setPast] = useState<StepGuide[]>([]);
  const lastEdit = useRef({ tag: "", at: 0 });
  // Undo steps back through the pictures' changes; typing or dragging one thing is one step.
  const edit = (next: StepGuide, tag = "") => {
    const now = Date.now();
    if (!tag || tag !== lastEdit.current.tag || now - lastEdit.current.at > 1200) setPast((p) => [...p.slice(-49), guide]);
    lastEdit.current = { tag, at: now };
    setGuide(next);
  };
  const [tab, setTab] = useState<"step" | "flip" | number>("step"); // a number: that picture
  const [tapped, setTapped] = useState<string | null>(null);
  const [labelling, setLabelling] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [toolName, setToolName] = useState("");
  const [subName, setSubName] = useState(() => (subCode && place.systemId ? book.subName(place.systemId, subCode) : ""));
  const [body, setBody] = useState(step?.body ?? "");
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
  // What it waits for (null: every step before it) and the job it is part of (Harel, 2027-01-01).
  const [needs, setNeeds] = useState<string[] | null>(() => step?.needs?.filter((id) => list.some((s) => s.id === id)) ?? null);
  const [job, setJob] = useState<Words | null>(() => (step ? (step.job ?? null) : (inJob ?? (list[index - 1] ?? list[index])?.job ?? null)));
  const [newJob, setNewJob] = useState(false);
  const jobs = useMemo(() => [...new Map(list.flatMap((s) => (s.job ? [[s.job.en, s.job] as const] : []))).values()], [list]);
  // What was written, to ask before it is thrown away. Turning the 3D alone isn't.
  const written = JSON.stringify([title, guide, body, subName, subRef, [...picked].sort(), refs, needs, job]);
  const [opened] = useState(written);
  const leave = async () => {
    if (busy) return;
    if (written !== opened && !(await askConfirm({ title: "Leave without saving?", body: "What you changed in this step is lost.", confirm: "Leave", danger: true }))) return;
    onClose();
  };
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
    for (const c of allCopies) m.set(c, has(ownSet, c) ? mine : (forCopy(refOf, c) ?? (has(beforeSet, c) ? "" : REST_PART)));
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
      t.leaveOut(restCopies.filter((c) => !near.has(c)));
      t.setClear(allCopies, false);
      t.setClear(restCopies, true);
    },
    [restCopies, near, allCopies],
  );
  // A picture's tab shows the picture as builders see it.
  const shotOn = typeof tab === "number" ? guide.shots[tab] : undefined;
  const flip = tab === "flip" ? guide.flip : null;
  const scene = useMemo(
    () => (typeof tab === "number" && guide.shots[tab] ? sceneOf(allCopies, before, own, guide.shots, tab, lang) : flip ? flipScene(allCopies, before, own, flip, wrong) : null),
    [tab, guide.shots, flip, wrong, allCopies, before, own, lang],
  );
  const showing = useRef("");
  useEffect(() => {
    if (!tools) return;
    const id = scene ? scene.id.split(":")[0] : "";
    const fresh = showing.current !== id;
    if (scene) tools.shot(scene, { time: 1, move: fresh });
    else {
      if (showing.current) tools.shot(null);
      applyView(tools);
    }
    showing.current = id;
  }, [tools, scene, applyView]);
  const marks = useMarks(tools, area);
  const copiesOf = (items: string[]) => (items.includes(ALL_NEW) ? allCopies.filter((c) => has(ownSet, c)) : allCopies.filter((c) => items.some((i) => covers(i, c))));
  const setShot = (s: StepShot, tag?: string) => typeof tab === "number" && edit({ ...guide, shots: guide.shots.map((x, i) => (i === tab ? s : x)) }, tag && `${tab}:${tag}`);
  const openTab = (t: "step" | "flip" | number) => {
    setTab(t);
    setTapped(null);
    setLabelling(false);
  };
  // The first picture starts with the step's parts sliding in the free way, ready to correct.
  const addShot = () => {
    const shot = newShot(tools?.shotPose() ?? step?.camera ?? null);
    const mine = copiesOf([ALL_NEW]);
    if (!guide.shots.length && tools && mine.length) shot.moves = [{ items: [ALL_NEW], path: [tools.wayOut(mine) ?? [0, 0, 60]], start: 0, end: 1, at: tools.shotCentres(mine) }];
    edit({ ...guide, shots: [...guide.shots, shot] });
    openTab(guide.shots.length);
  };
  const addTool = () => {
    const t = toolName.trim();
    if (t && !guide.tools.includes(t)) edit({ ...guide, tools: [...guide.tools, t] });
    setToolName("");
  };

  // Which step here already uses each item: a copy shows it on hover, the list counts them, so a
  // screw isn't put in two steps (Harel, 2026-12-21).
  const usedIn = useMemo(() => {
    const m = new Map<string, number>();
    list.forEach((s, i) => s.id !== step?.id && stepKeys(book, s).forEach((k) => !m.has(k) && m.set(k, i + 1)));
    return m;
  }, [list, step, book]);
  const partByKey = useMemo(() => new Map(data.parts.map((p) => [p.key, p])), [data.parts]);
  const partOfItem = useMemo(() => partFinder(data), [data]);
  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of allCopies) {
      const n = forCopy(usedIn, c);
      m.set(c, `${partOfItem(c)?.name ?? ""}${n ? ` · step ${n}` : ""}`);
    }
    return m;
  }, [allCopies, usedIn, partOfItem]);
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
    if (tab !== "step") return setTapped(c);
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
  // Their part or copy left CAD: named nowhere above, and later steps wait for them until they are out.
  const lost = lostItems(picked, partByKey, copies);
  const chosen = byPart(picked).flatMap(({ key, copies: n }) => (partByKey.get(key) ? [{ p: partByKey.get(key)!, n }] : []));

  // Stills already in R2 from a save that was refused: the next try sends only what changed.
  const uploaded = useRef(new Map<string, string>());
  // `over`: save over what someone else saved since this window opened.
  const save = async (over = false) => {
    if (isSub && !subRef) return toast("Pick a system.", true);
    if (asSub && !subName.trim()) return toast("Give the sub-assembly a name.", true);
    const named = { en: title.en.trim(), he: title.he.trim() };
    if (target.kind === "step" && !named.en && !named.he) return toast("Give the step a title.", true);
    setBusy(true);
    // Each picture drawn as builders see it, one after the other from the 3D already open; one that
    // can't be drawn or sent keeps the still it had. A step with no pictures keeps the view it's in.
    const sent = async (still: string | null | undefined) => {
      if (!still) return null;
      const key = uploaded.current.get(still) ?? (await uploadStill(still));
      if (key) uploaded.current.set(still, key);
      return key;
    };
    const sigOf = (s: Scene) => (shown ? stillSig(shown, s, colors) : undefined);
    const g: StepGuide = structuredClone({ ...guide, titleHe: named.he });
    let camera = tab === "step" ? (tools?.shotPose() ?? step?.camera ?? null) : (step?.camera ?? null);
    let imageKey = step?.imageKey ?? null;
    if (g.shots.length) {
      const scenes = g.shots.map((_, i) => sceneOf(allCopies, before, own, g.shots, i, lang));
      const stills = scenes.map((s) => tools?.still(s));
      await Promise.all(g.shots.map(async (x, i) => {
        const key = await sent(stills[i]);
        if (key) Object.assign(x, { imageKey: key, look: LOOK, sig: sigOf(scenes[i]) });
      }));
      camera = g.shots[0].camera ?? camera;
      imageKey = g.shots[0].imageKey;
    } else imageKey = (await sent(tools?.still({ id: "step", camera, hidden: restCopies, clear: [], cut: null, moves: [], labels: [] }, 1))) ?? imageKey;
    if (g.flip) {
      const f = g.flip;
      const [ok, bad] = [false, true].map((w) => tools?.still(flipScene(allCopies, before, own, f, w), 1));
      const [okKey, badKey] = await Promise.all([sent(ok), sent(bad)]);
      if (okKey && badKey) Object.assign(f, { okKey, badKey, look: LOOK, sig: sigOf(flipScene(allCopies, before, own, f, false)) });
    }
    const r = await safeAction(() => saveAssemblyStep(robotId, {
      id: step?.id ?? null,
      systemId: place.systemId,
      subCode: place.sub,
      kind: target.kind,
      subRef: subCode,
      systemRef: target.kind === "system" ? subRef : null,
      sub: asSub ? { name: subName.trim(), partKeys: [...picked] } : undefined,
      title: asSub ? "" : named.en || named.he,
      guide: g,
      body,
      critical: step?.critical ?? false, // no longer shown (Harel, 2026-12-26)
      partKeys: target.kind === "step" ? [...picked] : [],
      stepRefs: refs,
      needs,
      ...(place.systemId && !place.sub && { job: job && (job.en.trim() || job.he.trim()) ? job : null }),
      camera,
      imageKey,
      before: step ? null : (target.before ?? null),
      seen: over ? null : (step?.updatedAt ?? null),
    }));
    setBusy(false);
    if (r.changed) {
      // Nothing written is lost: the window stays open whatever is answered.
      if (await askConfirm({ title: "Someone else saved this step meanwhile", body: "Saving puts yours in place of theirs. Cancel keeps this window open.", confirm: "Save mine", danger: true })) await save(true);
      return;
    }
    if (r.error) return toast(r.error, true);
    if (r.unticked) toast("Its parts changed, so it isn't ticked any more.");
    // The action's reply already carries the page drawn again (it revalidates).
    onClose(r.id);
  };

  return (
    <Dialog open guard onClose={() => void leave()} title={asSub ? (step ? "Edit sub-assembly" : "New sub-assembly") : step ? "Edit step" : target.kind === "system" ? "New system step" : "New step"} width="w-[min(75rem,96vw)]">
      <div data-keeps-page="" className="mb-3 flex flex-wrap items-center gap-1.5">
        {(["step", ...guide.shots.map((_, i) => i), ...(guide.flip ? (["flip"] as const) : [])] as const).map((t) => (
          <button key={t} type="button" onClick={() => openTab(t)} aria-pressed={tab === t} className="btn h-9 px-3 text-sm aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-white">
            {t === "step" ? "Step" : t === "flip" ? "Right and wrong" : `Picture ${t + 1}`}
          </button>
        ))}
        {guide.shots.length < MAX_SHOTS && (
          <button type="button" className="btn h-9 px-3 text-sm" onClick={addShot} disabled={!tools}>
            + Picture
          </button>
        )}
        <span className="flex-1" />
        {past.length > 0 && (
          <button
            type="button"
            className="btn h-9 px-3 text-sm"
            onClick={() => {
              const was = past[past.length - 1];
              setPast((p) => p.slice(0, -1));
              setGuide(was);
              lastEdit.current.tag = "";
              if (typeof tab === "number" && !was.shots[tab]) openTab(was.shots.length ? was.shots.length - 1 : "step");
              if (tab === "flip" && !was.flip) openTab("step");
            }}
          >
            <Icon name="undo" className="h-4 w-4" /> Undo
          </button>
        )}
        <Segmented label="Language of the text" value={lang} onChange={setLang} options={[{ value: "en", label: "English" }, { value: "he", label: "עברית" }]} />
      </div>
      {/* About as tall whatever the tab, so the buttons above don't move under the mouse. */}
      <div className="grid gap-4 lg:min-h-[38rem] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="max-lg:sticky max-lg:top-0 max-lg:z-20 max-lg:bg-surface lg:sticky lg:top-0 lg:self-start">
          <div ref={area} className="relative aspect-[16/10] overflow-hidden rounded-md border border-line bg-surface">
            {shown ? (
              <>
                <StepCanvas model={shown} colors={colors} mode="build" camera={step?.camera} names={names} onPick={onPick} onTools={setTools} />
                {scene && (
                  <ShotMarks
                    marks={marks.m}
                    w={marks.w}
                    h={marks.h}
                    onDrag={
                      shotOn &&
                      ((n, dx, dy) => {
                        const k = Math.min(1, marks.h / 340) || 1;
                        setShot({ ...shotOn, labels: shotOn.labels.map((l, i) => (i === n ? { ...l, d: [l.d[0] + dx / k, l.d[1] + dy / k] } : l)) }, `drag${n}`);
                      })
                    }
                  />
                )}
                {labelling && shotOn && (
                  <div
                    className="absolute inset-0 z-10 cursor-crosshair"
                    onClick={(e) => {
                      const hit = tools?.shotPoint(e.clientX, e.clientY);
                      if (!hit) return toast("Tap a part.");
                      const text = { ...noWords(), [lang]: lang === "he" ? "כאן" : "Here" };
                      setShot({ ...shotOn, labels: [...shotOn.labels, { item: hit.key, at: hit.at, d: [shotOn.labels.length % 2 ? -70 : 70, -60], text }] });
                      setLabelling(false);
                    }}
                  />
                )}
              </>
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">{onReload ? <LoadFailed onRetry={onReload} /> : model === null ? "No 3D model yet: the step saves without a view." : "Loading the 3D view…"}</div>
            )}
          </div>
          <p className="mt-1.5 text-xs text-subtle">
            {tab !== "step"
              ? "Turn the view the way builders should see it, then Use this view."
              : isSub
              ? "Turn the view the way builders should see the system; Save keeps it."
              : asSub
                ? "Tap the parts that make up this sub-assembly (a part in another sub-assembly moves here). Turn the view the way builders should see it; Save keeps it."
                : "Tap parts to add them to this step (orange). The others are from earlier steps. Turn the view the way builders should see it; Save keeps it."}
          </p>
        </div>
        <div className="space-y-3">
          {shotOn && scene && (
            <PictureEditor
              key={shotOn.id}
              shot={shotOn}
              scene={scene}
              lang={lang}
              tools={tools}
              tapped={tapped}
              nameOf={(i) => partOfItem(i)?.name ?? ""}
              copiesOf={copiesOf}
              hasOwn={own.length > 0}
              labelling={labelling}
              onLabelling={setLabelling}
              onChange={setShot}
              onDelete={() => {
                edit({ ...guide, shots: guide.shots.filter((x) => x.id !== shotOn.id) });
                openTab(guide.shots.length > 1 ? Math.max(0, (tab as number) - 1) : "step");
              }}
              onFlip={(item) => {
                edit({ ...guide, flip: { item, axis: "x", camera: tools?.shotPose() ?? null, cut: null, ok: noWords(), bad: noWords(), okKey: null, badKey: null } });
                setWrong(true);
                openTab("flip");
              }}
            />
          )}
          {flip && (
            <FlipEditor
              flip={flip}
              wrong={wrong}
              onWrong={setWrong}
              lang={lang}
              tools={tools}
              name={partOfItem(flip.item)?.name ?? ""}
              onChange={(f, tag) => edit({ ...guide, flip: f }, tag && `flip:${tag}`)}
              onDelete={() => {
                edit({ ...guide, flip: null });
                openTab("step");
              }}
            />
          )}
          {/* Kept while a picture's tab is open: the part search and the fields keep what was typed. */}
          <div className={`space-y-3 ${tab === "step" ? "" : "hidden"}`}>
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
              <WordsInput value={title} lang={lang} onChange={setTitle} max={200} label="Title" placeholder={isSub && picked1 ? picked1.name : "Press bearings into the side plates"} />
            </label>
          )}
          <label className="block">
            <span className="label">Note (optional)</span>
            <textarea dir="auto" className="input min-h-16 w-full" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} placeholder="Anything the pictures don't say" />
          </label>
          <div>
            <p className="label">Check before you continue</p>
            <WordsInput value={guide.check} lang={lang} onChange={(check) => edit({ ...guide, check }, "check")} max={300} label="Check before you continue" placeholder="The shaft turns freely by hand" />
          </div>
          <div>
            <p className="label">Watch out (optional)</p>
            <WordsInput value={guide.warn ?? noWords()} lang={lang} onChange={(warn) => edit({ ...guide, warn }, "warn")} max={300} label="Watch out" placeholder="The bearing goes in flange first" />
          </div>
          <div>
            <p className="label">Why now (optional)</p>
            <WordsInput value={guide.why ?? noWords()} lang={lang} onChange={(why) => edit({ ...guide, why }, "why")} max={160} label="Why now" placeholder="Before the side plate closes the way in" />
          </div>
          <div>
            <p className="label">Tools</p>
            <div className="flex gap-1.5">
              <input
                className="input"
                dir="auto"
                value={toolName}
                maxLength={60}
                list="step-tools"
                aria-label="Tools"
                placeholder="4 mm hex key"
                onChange={(e) => setToolName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  addTool();
                }}
              />
              <datalist id="step-tools">
                {[...new Set([...data.steps.flatMap((s) => s.guide?.tools ?? []), ...COMMON_TOOLS])].map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
              <button type="button" className="btn h-9 px-3 text-sm pointer-coarse:h-10" onClick={addTool} disabled={!toolName.trim()}>
                Add
              </button>
            </div>
            {guide.tools.length > 0 && (
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {guide.tools.map((t) => (
                  <li key={t} className="flex items-center rounded-md bg-raised pl-2 text-sm">
                    <span translate="no">{t}</span>
                    <button type="button" className="press flex h-8 w-8 items-center justify-center text-muted hover:text-fg" onClick={() => edit({ ...guide, tools: guide.tools.filter((x) => x !== t) })} aria-label={`Remove ${t}`}>
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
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
                      <span translate="no" dir="auto" className="min-w-0 truncate">{p.name}</span>
                      {/* Single copies: how many of all; the whole part: every copy. */}
                      <span className="shrink-0 text-xs text-fg-2 tabular-nums">{n === null ? `all ×${copies.get(p.key)?.length || p.qty}` : `×${n} of ${copies.get(p.key)?.length ?? p.qty}`}</span>
                      {p.cots && <span className="shrink-0 rounded bg-amber-500/15 px-1 text-[0.625rem] font-bold text-warn">COTS</span>}
                      <button onClick={() => setPicked((x) => dropAll(x, p.key))} className="press flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted hover:bg-surface hover:text-fg" aria-label={`Remove ${p.name}`}>
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {lost.length > 0 && (
                <p className="mt-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-warn">
                  <span>{lost.length === 1 ? "1 part isn't in CAD any more" : `${lost.length} parts aren't in CAD any more`}</span>
                  <button type="button" className="btn h-8 px-2.5 text-xs pointer-coarse:h-10" onClick={() => setPicked((p) => new Set([...p].filter((i) => !lost.includes(i))))}>
                    Take out
                  </button>
                </p>
              )}
              <p className="mt-1.5 text-xs text-subtle">Or tap parts in the 3D: a tap takes that one copy, Shift-click every copy.</p>
            </div>
          )}
          {place.systemId && !place.sub && (
            <div>
              <p className="label mb-1">Job</p>
              <div className="flex flex-wrap gap-1.5">
                {jobs.map((j) => (
                  <button key={j.en} type="button" translate="no" dir="auto" aria-pressed={!newJob && job?.en === j.en} onClick={() => (setNewJob(false), setJob(!newJob && job?.en === j.en ? null : j))} className={CHIP}>
                    {say(j, lang)}
                  </button>
                ))}
                <button type="button" aria-pressed={newJob} onClick={() => (setNewJob(!newJob), setJob(newJob ? null : noWords()))} className={CHIP}>
                  + New job
                </button>
              </div>
              {newJob && (
                <div className="mt-1.5">
                  <WordsInput value={job ?? noWords()} lang={lang} onChange={setJob} max={MAX_JOB} label="Job" placeholder="Gearbox" />
                </div>
              )}
              <p className="mt-1.5 text-xs text-subtle">Steps of one job are built at one bench, and are one row in Branches.</p>
            </div>
          )}
          {target.kind === "step" && earlier.length > 0 && (
            <div>
              <p className="label mb-1">Can start after</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" aria-pressed={needs === null} onClick={() => setNeeds(needs === null ? [] : null)} className={CHIP}>
                  Every step before it
                </button>
                {earlier.filter((e) => needs?.includes(e.id)).map((e) => (
                  <button key={e.id} type="button" aria-pressed onClick={() => setNeeds((n) => n!.filter((x) => x !== e.id))} title="Take out" className={`${CHIP} flex max-w-full items-center gap-1.5`}>
                    <span className="shrink-0 tabular-nums">{list.indexOf(e) + 1}.</span>
                    <span translate="no" dir="auto" className="min-w-0 truncate">{stepTitle(book, e, appLang)}</span>
                    <span aria-hidden className="text-muted">✕</span>
                  </button>
                ))}
                <select className="input w-44" value="" aria-label="Add a step" onChange={(e) => setNeeds((n) => [...(n ?? []), e.target.value])}>
                  <option value="">+ Add a step</option>
                  {earlier.filter((e) => !needs?.includes(e.id)).map((e) => (
                    <option key={e.id} value={e.id} translate="no">{`${list.indexOf(e) + 1}. ${stepTitle(book, e, appLang)}`}</option>
                  ))}
                </select>
              </div>
              {needs?.length === 0 && <p className="mt-1.5 text-xs text-subtle">Nothing: it can start at once.</p>}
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
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button className="btn h-10 px-4" onClick={() => void leave()} disabled={busy}>
              Cancel
            </button>
            <button className="btn-primary h-10 px-5" onClick={() => void save()} disabled={busy}>
              {busy ? "Saving…" : "Save step"}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
