"use client";

import { useState } from "react";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import { Checkbox } from "@/components/ui/Checkbox";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { itemKey } from "@/lib/assembly/copies";
import { ALL_NEW, inTurn, noWords, type CutAxis, type Scene, type ShotCut, type ShotMove, type StepFlip, type StepShot, type V3, type Words } from "@/lib/assembly/guide";
import { useInWay } from "./inWay";
import { Player } from "./ShotStage";

export type Lang = "en" | "he";

// A text of the step in the language being written; the other one shows as its hint.
export function WordsInput({ value, lang, onChange, max, label, placeholder, rows }: { value: Words; lang: Lang; onChange: (w: Words) => void; max: number; label: string; placeholder?: string; rows?: number }) {
  const other = value[lang === "en" ? "he" : "en"];
  const props = {
    dir: lang === "he" ? "rtl" : "ltr",
    value: value[lang],
    maxLength: max,
    "aria-label": label,
    placeholder: other || placeholder,
    translate: "no" as const,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...value, [lang]: e.target.value }),
  };
  return rows ? <textarea {...props} rows={rows} className="input" /> : <input {...props} className="input" />;
}

const small = "btn h-8 px-2.5 text-xs pointer-coarse:h-10 aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-white";
// Where a part comes from, in Onshape's own directions.
const WAYS: [string, V3][] = [
  ["Above", [0, 0, 1]],
  ["Below", [0, 0, -1]],
  ["Left", [-1, 0, 0]],
  ["Right", [1, 0, 0]],
  ["In front", [0, -1, 0]],
  ["Behind", [0, 1, 0]],
];
const long = (v: V3) => Math.hypot(...v);
const scaled = (v: V3, to: number): V3 => v.map((n) => Math.round((n / (long(v) || 1)) * to * 10) / 10) as V3;

function CutEditor({ cut, tools, onChange }: { cut: ShotCut | null; tools: SceneTools | null; onChange: (c: ShotCut | null) => void }) {
  const [lo, hi] = (cut && tools?.shotRange(cut.axis)) || [-100, 100];
  return (
    <div>
      <p className="label">Cut it open</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {(["", "x", "y", "z"] as const).map((a) => (
          <button
            key={a}
            type="button"
            className={small}
            aria-pressed={(cut?.axis ?? "") === a}
            onClick={() => {
              if (!a) return onChange(null);
              const [l, h] = tools?.shotRange(a) ?? [0, 0];
              onChange({ axis: a, at: Math.round((l + h) / 2), flip: cut?.flip ?? false });
            }}
          >
            {a === "" ? "No cut" : a === "x" ? "From the side" : a === "y" ? "From the front" : "From the top"}
          </button>
        ))}
        {cut && (
          <button type="button" className={small} onClick={() => onChange({ ...cut, flip: !cut.flip })}>
            Other side
          </button>
        )}
      </div>
      {cut && <input type="range" min={lo} max={hi} value={cut.at} onChange={(e) => onChange({ ...cut, at: Number(e.target.value) })} className="mt-1.5 h-9 w-full accent-accent" aria-label="Where the cut is" />}
    </div>
  );
}

// One picture of a step (CAD): its sentence, its view, what slides in and from where, the cut, and
// what's done to the part tapped in the 3D.
export function PictureEditor({
  shot,
  scene,
  lang,
  tools,
  tapped,
  nameOf,
  copiesOf,
  hasOwn,
  labelling,
  onLabelling,
  onChange,
  onDelete,
  onFlip,
}: {
  shot: StepShot;
  scene: Scene;
  lang: Lang;
  tools: SceneTools | null;
  tapped: string | null; // the copy tapped in the 3D
  nameOf: (item: string) => string;
  copiesOf: (items: string[]) => string[]; // the copies drawn that some items are (ALL_NEW too)
  hasOwn: boolean; // the step adds parts
  labelling: boolean; // the next tap on the 3D places a label
  onLabelling: (on: boolean) => void;
  onChange: (s: StepShot, tag?: string) => void; // tag: quick changes of one thing are one Undo
  onDelete: () => void;
  onFlip: (item: string) => void;
}) {
  const [every, setEvery] = useState(false);
  const inWay = useInWay(tools, scene);
  const item = tapped && (every ? itemKey(tapped) : tapped);
  const without = (list: string[], i: string) => list.filter((x) => x !== i && x !== itemKey(i));
  const toggle = (k: "clear" | "hidden", i: string) => onChange({ ...shot, [k]: shot[k].includes(i) ? without(shot[k], i) : [...without(shot[k], i), i] });
  const atOnce = shot.moves.length > 1 && shot.moves.every((m) => m.start === 0 && m.end === 1);
  const moves = (list: ShotMove[], together = atOnce) => (together ? list.map((m) => ({ ...m, start: 0, end: 1 })) : inTurn(list));
  // A new move comes out the free way, worked out from the parts around it.
  const addMove = (items: string[]) => {
    const find = copiesOf(items);
    const way = tools?.wayOut(find) ?? [0, 0, 60];
    onChange({ ...shot, moves: moves([...shot.moves, { items, path: [way as V3], start: 0, end: 1, at: tools?.shotCentres(find) ?? [] }]) });
  };
  const setMove = (i: number, m: ShotMove, tag?: string) => onChange({ ...shot, moves: shot.moves.map((x, j) => (j === i ? m : x)) }, tag);
  const chip = (i: string, off: () => void) => (
    <li key={i} className="flex max-w-full items-center gap-1 rounded-md bg-raised py-0.5 pr-0.5 pl-2 text-xs">
      <span translate="no" dir="auto" className="truncate">{nameOf(i)}</span>
      <button type="button" className="press flex h-7 w-7 shrink-0 items-center justify-center text-muted hover:text-fg" onClick={off} aria-label={`Remove ${nameOf(i)}`}>
        ✕
      </button>
    </li>
  );
  return (
    <div className="space-y-4">
      <div>
        <p className="label">What to do in this picture</p>
        <WordsInput value={shot.text} lang={lang} onChange={(text) => onChange({ ...shot, text }, "text")} max={300} label="What to do in this picture" placeholder="Slide the bearing in until it sits flush" rows={2} />
        {/* The film swings round slowly, with "Turn it over" on it: take this view from the other side. */}
        <label className="mt-1.5 flex items-center gap-2 text-sm pointer-coarse:min-h-9">
          <input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={!!shot.turn} onChange={(e) => onChange({ ...shot, turn: e.target.checked || undefined })} />
          <span>Turn it over first</span>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className="btn-primary h-9 px-3 text-sm" disabled={!tools} onClick={() => tools && onChange({ ...shot, camera: tools.shotPose() })}>
          Use this view
        </button>
        <button type="button" className="btn h-9 px-3 text-sm aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-white" aria-pressed={labelling} disabled={!tools} onClick={() => onLabelling(!labelling)}>
          Add a label
        </button>
        <button type="button" className="btn h-9 px-3 text-sm text-bad" onClick={onDelete}>
          Delete picture
        </button>
      </div>
      {labelling && <p className="text-xs font-semibold text-accent">Tap the hole or face it points at.</p>}

      <div className="rounded-md border border-line p-2.5">
        {tapped ? (
          <>
            <div className="mb-2 flex items-center gap-2">
              <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold">{nameOf(tapped)}</span>
              <Checkbox checked={every} onChange={setEvery}>
                <span className="text-xs">Every copy</span>
              </Checkbox>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className={small} onClick={() => addMove([item!])}>
                Slides in
              </button>
              <button type="button" className={small} aria-pressed={shot.clear.includes(item!)} onClick={() => toggle("clear", item!)}>
                See-through
              </button>
              <button type="button" className={small} onClick={() => toggle("hidden", item!)}>
                Hide
              </button>
              <button type="button" className={small} onClick={() => onFlip(tapped)}>
                Easy to put in wrong
              </button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted">Tap a part in the 3D to move it, hide it or see through it.</p>
        )}
      </div>

      <div>
        <p className="label">What slides in</p>
        <ul className="space-y-2">
          {shot.moves.map((m, i) => {
            const way = m.path[0];
            const hit = inWay.get(m.path);
            return (
              <li key={i} className="rounded-md border border-line p-2.5">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{m.items.includes(ALL_NEW) ? <span>All of this step&apos;s parts</span> : <span translate="no">{m.items.map(nameOf).join(", ")}</span>}</span>
                  <button type="button" className="press flex h-8 w-8 items-center justify-center text-muted hover:text-fg" onClick={() => onChange({ ...shot, moves: moves(shot.moves.filter((_, j) => j !== i)) })} aria-label="Remove">
                    ✕
                  </button>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted">Comes from</span>
                  {WAYS.map(([name, d]) => (
                    <button key={name} type="button" className={small} aria-pressed={long(way) > 0 && d.every((x, k) => Math.abs(x - way[k] / long(way)) < 0.02)} onClick={() => setMove(i, { ...m, path: [scaled(d, long(way) || 60)] })}>
                      {name}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={small}
                    disabled={!tools}
                    onClick={() => {
                      const w = tools?.wayOut(scene.moves[i]?.keys ?? []);
                      if (w) setMove(i, { ...m, path: [w as V3] });
                    }}
                  >
                    Find the free way
                  </button>
                </div>
                {hit && (
                  <p className="mt-1.5 text-xs font-semibold text-warn">
                    <span>Runs into</span> <span translate="no">{nameOf(hit)}</span>
                  </p>
                )}
                <label className="mt-1.5 flex items-center gap-2 text-xs text-muted">
                  <span className="shrink-0">How far</span>
                  <input type="range" min={10} max={400} value={Math.round(long(way))} onChange={(e) => setMove(i, { ...m, path: [scaled(way, Number(e.target.value)), ...m.path.slice(1)] }, `far${i}`)} className="h-8 min-w-0 flex-1 accent-accent" />
                  <span className="w-14 text-right tabular-nums">{`${Math.round(long(way))} mm`}</span>
                </label>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {hasOwn && !shot.moves.some((m) => m.items.includes(ALL_NEW)) && (
            <button type="button" className={small} disabled={!tools} onClick={() => addMove([ALL_NEW])}>
              + All of this step&apos;s parts
            </button>
          )}
          {shot.moves.length > 1 && (
            <Checkbox checked={atOnce} onChange={(on) => onChange({ ...shot, moves: moves(shot.moves, on) })}>
              <span className="text-sm">All at once</span>
            </Checkbox>
          )}
        </div>
        <Player tools={tools} scene={scene} auto={false} className="mt-2" />
      </div>

      <CutEditor cut={shot.cut} tools={tools} onChange={(cut) => onChange({ ...shot, cut }, "cut")} />

      {(shot.clear.length > 0 || shot.hidden.length > 0) && (
        <div className="grid grid-cols-2 gap-3">
          {(["clear", "hidden"] as const).map((k) => (
            <div key={k} className="min-w-0">
              {shot[k].length > 0 && (
                <>
                  <p className="label">{k === "clear" ? "See-through" : "Hidden"}</p>
                  <ul className="flex flex-wrap gap-1">{shot[k].map((i) => chip(i, () => onChange({ ...shot, [k]: shot[k].filter((x) => x !== i) })))}</ul>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {shot.labels.length > 0 && (
        <div>
          <p className="label">Labels</p>
          <ul className="space-y-1.5">
            {shot.labels.map((l, i) => (
              <li key={i} className="flex items-center gap-1.5">
                <div className="min-w-0 flex-1">
                  <WordsInput value={l.text} lang={lang} onChange={(text) => onChange({ ...shot, labels: shot.labels.map((x, j) => (j === i ? { ...x, text } : x)) }, `label${i}`)} max={80} label="Label" placeholder="This hole" />
                </div>
                <button type="button" className="press flex h-9 w-9 shrink-0 items-center justify-center text-muted hover:text-fg" onClick={() => onChange({ ...shot, labels: shot.labels.filter((_, j) => j !== i) })} aria-label="Remove">
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-subtle">Drag a label in the 3D to where it reads best.</p>
        </div>
      )}
    </div>
  );
}

// The part that's easy to put in wrong: how it's turned over, and what tells the two apart.
export function FlipEditor({ flip, wrong, onWrong, lang, tools, name, onChange, onDelete }: { flip: StepFlip; wrong: boolean; onWrong: (w: boolean) => void; lang: Lang; tools: SceneTools | null; name: string; onChange: (f: StepFlip, tag?: string) => void; onDelete: () => void }) {
  return (
    <div className="space-y-4">
      <p className="text-sm">
        <span translate="no" className="font-semibold">{name}</span> <span className="text-muted">is shown right and turned over, side by side.</span>
      </p>
      <Segmented label="Right or wrong" value={wrong ? "wrong" : "right"} onChange={(v) => onWrong(v === "wrong")} options={[{ value: "right", label: "Right way" }, { value: "wrong", label: "Wrong way" }]} />
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className="btn-primary h-9 px-3 text-sm" disabled={!tools} onClick={() => tools && onChange({ ...flip, camera: tools.shotPose() })}>
          Use this view
        </button>
        <span className="ml-1 text-xs text-muted">Turned over</span>
        {(["x", "y", "z"] as CutAxis[]).map((a, i) => (
          <button key={a} type="button" className={small} aria-pressed={flip.axis === a} onClick={() => onChange({ ...flip, axis: a })}>
            {["End over end", "Upside down", "Back to front"][i]}
          </button>
        ))}
      </div>
      <CutEditor cut={flip.cut} tools={tools} onChange={(cut) => onChange({ ...flip, cut }, "cut")} />
      <div>
        <p className="label">What&apos;s right</p>
        <WordsInput value={flip.ok ?? noWords()} lang={lang} onChange={(ok) => onChange({ ...flip, ok }, "ok")} max={120} label="What's right" placeholder="Flange on the outside" />
      </div>
      <div>
        <p className="label">What&apos;s wrong</p>
        <WordsInput value={flip.bad ?? noWords()} lang={lang} onChange={(bad) => onChange({ ...flip, bad }, "bad")} max={120} label="What's wrong" placeholder="Flange on the inside" />
      </div>
      <button type="button" className="btn h-9 px-3 text-sm text-bad" onClick={onDelete}>
        <Icon name="close" className="h-4 w-4" /> Remove these two pictures
      </button>
    </div>
  );
}
