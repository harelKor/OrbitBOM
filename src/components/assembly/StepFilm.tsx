"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import { SHOT_BACK } from "@/components/viewer/shots";
import { Icon } from "@/components/ui/Icon";
import { itemKey } from "@/lib/assembly/copies";
import type { Scene } from "@/lib/assembly/guide";
import { readingTime, type Kind } from "@/lib/assembly/film";
import type { AssemblyData } from "@/lib/data/assembly";
import { parseFastener } from "@/lib/inventory/fastener";
import { ShotMarks } from "./ShotMarks";
import { calm, StillShot, useMarks } from "./ShotStage";
import { StepCanvas } from "./StepCanvas";
import type { FilmFeed } from "./Tray";
import { partOf, type StepView } from "./stepView";
import { usePageScroll } from "./usePageScroll";

// The bench stands in the dark in light mode too, like the kept pictures.
const DARK = { "--color-surface": "#151925", "--color-ink": "#0b0d14", "--color-raised": "#1d2230", "--color-line": "#272d3d", "--color-line-strong": "#353c50", "--color-fg": "#eef0f6", "--color-fg-2": "#cfd3de", "--color-muted": "#a3a9b8" } as CSSProperties;

export type Chapter = { at: number; n: number }; // the picture playing; a new `n` plays it again

// A step as one film (Harel, 2026-12-26, like the LEGO app's): the parts wait in the tray under it (Tray.tsx),
// fly out and go in one by one, and it carries on through the step's pictures by itself till the last.
// Turning the view by hand leaves the film running and the camera where it was put.
export function StepFilm({
  data,
  view,
  sentences,
  chapter,
  onChapter,
  picked,
  stills,
  feed,
  onTools,
}: {
  data: AssemblyData;
  view: StepView;
  sentences: string[];
  chapter: Chapter;
  onChapter: (c: Chapter) => void;
  picked: readonly string[] | null; // copies to light up (a row of the checklist under the mouse)
  stills: (string | null)[]; // one still to be drawn (null) holds the film back a moment
  feed: FilmFeed; // tells the tray where the parts are
  onTools: (t: SceneTools | null) => void;
}) {
  const [tools, setTools] = useState<SceneTools | null>(null);
  const [loaded, setLoaded] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const marks = useMarks(tools, box);
  usePageScroll(box);
  useEffect(() => {
    if (!tools) return;
    let off = false;
    void tools.whenLoaded().then(() => !off && setLoaded(true));
    onTools(tools);
    return () => {
      off = true;
      onTools(null);
    };
  }, [tools, onTools]);
  // A part tapped in the step's 3D opens its window (Harel, 2026-11-11).
  const open = (key: string | null) => {
    const p = key ? partOf(data, key) : undefined;
    if (p) void openPartWindow(p.id);
  };
  const ready = loaded && stills.every((s) => s !== null);
  useEffect(() => {
    if (!tools || !ready) return;
    const off = tools.watchFilm(feed.setFrame);
    return () => {
      off();
      feed.setFrame(null);
    };
  }, [tools, ready, feed]);
  const still = stills[chapter.at];
  return (
    // A finger up or down scrolls on, sideways turns it.
    <div className="absolute inset-0" style={DARK}>
      <div ref={box} className="absolute inset-0 [&_canvas]:[touch-action:pan-y]!">
        <StepCanvas model={view.shown!} colors={view.colors} mode="build" names={view.names} selected={picked} cube={false} onPick={open} onHover={feed.setHover} onTools={setTools} />
        <ShotMarks marks={marks.m} w={marks.w} h={marks.h} />
      </div>
      {/* Its still stays until the parts are in, so waking up doesn't blink. */}
      {!ready && <div className="absolute inset-0" style={{ background: SHOT_BACK }}>{still && <StillShot url={still} scene={view.scenes[chapter.at]} />}</div>}
      {ready && tools && <Controls tools={tools} view={view} sentences={sentences} chapter={chapter} onChapter={onChapter} />}
    </div>
  );
}

// A step where no part moves in any picture is a plain 3D view, with no player (Harel, 2026-12-26).
export const hasFilm = (scenes: readonly Scene[]) => scenes.some((s) => s.moves.some((m) => m.keys.length > 0));

const ROUND = "press flex shrink-0 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm hover:bg-white/25 active:scale-[0.96]";

function Controls({ tools, view, sentences, chapter, onChapter }: { tools: SceneTools; view: StepView; sentences: string[]; chapter: Chapter; onChapter: (c: Chapter) => void }) {
  const { scenes, names } = view;
  const kindOf = useCallback(
    (key: string): Kind => {
      const k = parseFastener(names.get(key) ?? names.get(itemKey(key)) ?? "")?.kind;
      return k === "screw" || k === "nut" ? k : "other";
    },
    [names],
  );
  const n = scenes.length;
  const still = !hasFilm(scenes);
  const { at } = chapter;
  const [playing, setPlaying] = useState(() => !still && !calm());
  const [shown, setShown] = useState(0); // 0..1 of this picture
  const [free, setFree] = useState(false);
  const clock = useRef({ sec: 0, long: 1, hold: 1, began: false });
  const start = useRef<number | null>(null); // where in the picture to begin, 0..1 (the bar was dragged there)
  useEffect(() => tools.watchFree(setFree), [tools]);
  const draw = useCallback(() => {
    const c = clock.current;
    tools.filmTime(Math.min(c.sec, c.long));
    setShown(Math.min(1, c.sec / (c.long + c.hold)));
  }, [tools]);
  useEffect(() => {
    const c = clock.current;
    c.long = tools.film(scenes, at, kindOf, c.began);
    c.began = true;
    c.hold = readingTime(sentences[at] ?? "", c.long);
    c.sec = start.current !== null ? start.current * (c.long + c.hold) : still || calm() ? c.long : 0;
    start.current = null;
    tools.filmTime(Math.min(c.sec, c.long));
    const f = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(f);
  }, [tools, scenes, chapter, at, kindOf, sentences, draw, still]);
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      const c = clock.current;
      // It waits under an open window; a page that was away carries on where it was.
      const under = !!document.querySelector("dialog:modal");
      if (!under) c.sec += last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      if (under) return void (frame = requestAnimationFrame(tick));
      draw();
      if (c.sec < c.long + c.hold) frame = requestAnimationFrame(tick);
      else if (at < n - 1) onChapter({ at: at + 1, n: chapter.n });
      else setPlaying(false);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, at, n, chapter, onChapter, draw]);
  // Another picture picked from the list plays, stopped or not.
  const asked = useRef(chapter.n);
  useEffect(() => {
    if (asked.current === chapter.n) return;
    asked.current = chapter.n;
    if (still) return;
    const f = requestAnimationFrame(() => setPlaying(true));
    return () => cancelAnimationFrame(f);
  }, [chapter, still]);
  const ended = !playing && at === n - 1 && shown >= 0.999;
  const toggle = () => {
    if (playing) return setPlaying(false);
    if (ended || (calm() && shown > 0)) {
      start.current = 0;
      onChapter({ at: ended ? 0 : at, n: chapter.n });
    }
    setPlaying(true);
  };
  const seek = (v: number) => {
    setPlaying(false);
    const to = Math.min(n - 1, Math.floor(v * n));
    const part = Math.min(1, v * n - to);
    if (to !== at) {
      start.current = part;
      onChapter({ at: to, n: chapter.n });
    } else {
      clock.current.sec = part * (clock.current.long + clock.current.hold);
      draw();
    }
  };
  const fills = useMemo(() => Array.from({ length: n }, (_, i) => i), [n]);
  return (
    <>
      {free && (
        <button type="button" className={`${ROUND} absolute top-2 right-2 z-10 h-9 gap-1.5 px-3 text-xs font-semibold`} onClick={() => tools.backToFilm()}>
          <Icon name="replay" className="h-4 w-4" /> <span>Back to the view</span>
        </button>
      )}
      {!still && (
        <div data-keeps-page={playing ? "" : undefined} className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-center gap-3 bg-gradient-to-t from-black/70 to-transparent px-3 pt-10 pb-2.5 max-sm:pb-2">
          <button type="button" className={`${ROUND} pointer-events-auto h-10 w-10`} onClick={toggle} aria-label={playing ? "Pause" : ended ? "Play again" : "Play"}>
            <Icon name={playing ? "pause" : ended ? "replay" : "resume"} className="h-5 w-5" />
          </button>
          <div className="pointer-events-auto relative flex h-9 min-w-0 flex-1 items-center gap-1 rounded focus-within:outline-2 focus-within:outline-white">
            {fills.map((i) => (
              <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/25">
                <span className="block h-full rounded-full bg-white" style={{ width: `${i < at ? 100 : i > at ? 0 : shown * 100}%` }} />
              </span>
            ))}
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(((at + shown) / n) * 1000)}
              onChange={(e) => seek(Number(e.target.value) / 1000)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              aria-label="Move the parts slowly"
            />
          </div>
          {n > 1 && <span className="shrink-0 text-sm font-semibold text-white tabular-nums">{`${at + 1}/${n}`}</span>}
        </div>
      )}
    </>
  );
}
