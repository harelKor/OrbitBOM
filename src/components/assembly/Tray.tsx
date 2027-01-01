"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "@/components/ui/Icon";
import type { FilmFrame } from "@/components/viewer/shots";
import { partFinder } from "@/lib/assembly/copySizes";
import { ease } from "@/lib/assembly/film";
import { oneNeed } from "@/lib/assembly/partsList";
import { isIn, kitKey, kitTick as idOf, type StepRow as TrayRow } from "@/lib/assembly/stepRows";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { NEW_PART } from "./colors";
import { PartPeek } from "./PartPeek";
import { useTicks } from "./useTicks";

// A step's parts and its 3D as one thing (Harel, 2026-12-29: "new parts should move smoothly out of that
// step's parts list and into place in the 3D view, so members can easily see what each part is"). The tray
// under the picture holds a tile a part; as the film plays, each part flies out of its tile into the 3D and
// turns into the part there (the 3D side is filmTime in components/viewer/shots.ts). The tiles are also the
// list to check off before starting: the box in a tile's corner is "it's here", kept on this device.

// What the film and the tray tell each other: the film's frame, and the part under the mouse in the 3D.
export type FilmFeed = {
  frame: () => FilmFrame | null;
  hover: () => string | null;
  setFrame: (f: FilmFrame | null) => void;
  setHover: (key: string | null) => void;
  watch: (cb: () => void) => () => void;
};

export function makeFeed(): FilmFeed {
  let frame: FilmFrame | null = null;
  let hover: string | null = null;
  const cbs = new Set<() => void>();
  const tell = () => cbs.forEach((cb) => cb());
  return {
    frame: () => frame,
    hover: () => hover,
    setFrame: (f) => {
      frame = f;
      tell();
    },
    setHover: (k) => {
      if (k === hover) return;
      hover = k;
      tell();
    },
    watch: (cb) => {
      cbs.add(cb);
      return () => void cbs.delete(cb);
    },
  };
}

const none = () => () => {};
const nothing = () => null;

// "wait": all of it still in the tray; "now": going in; "some": some copies in; "in": all in. "plain": no film.
type State = "plain" | "wait" | "now" | "some" | "in";

// Each tile's state at this frame, as a short word, so the tray draws again only when one changes.
// A part with no copy in the 3D (left out of CAD, or a bought part drawn nowhere) has no state.
function statesOf(frame: FilmFrame | null, rows: readonly TrayRow[], rowOf: (key: string) => string | undefined, drawn: ReadonlySet<string>): string {
  if (!frame) return "";
  const waiting = new Map<string, number>();
  const going = new Map<string, number>();
  for (const k of frame.waiting) {
    const id = rowOf(k);
    if (id) waiting.set(id, (waiting.get(id) ?? 0) + 1);
  }
  for (const g of frame.going)
    for (const k of g.keys) {
      const id = rowOf(k);
      if (id) going.set(id, (going.get(id) ?? 0) + 1);
    }
  return rows
    .filter((r) => drawn.has(r.id))
    .map((r) => {
      const w = waiting.get(r.id) ?? 0;
      const g = going.get(r.id) ?? 0;
      const there = Math.max(0, r.qty - w - g);
      const state: State = g ? "now" : w && !there ? "wait" : w ? "some" : "in";
      return `${r.id}=${state}:${there}`;
    })
    .join(",");
}

export function Tray({
  data,
  step,
  rows,
  done,
  canWork,
  feed,
  drawn,
  onLight,
  slim = false,
}: {
  data: AssemblyData;
  step: AssemblyStep;
  rows: { parts: TrayRow[]; screws: TrayRow[] };
  drawn: ReadonlySet<string>; // the parts that have a copy in the step's 3D
  done: boolean;
  canWork: boolean;
  feed: FilmFeed | null; // the live film's, when this step plays
  onLight?: (partId: string | null) => void;
  slim?: boolean; // over the steps on a phone: one low row of pictures, no heading
}) {
  const all = useMemo(() => [...rows.parts, ...rows.screws], [rows]);
  const rowOf = useMemo(() => {
    const ids = new Set(all.map((r) => r.id));
    const find = partFinder(data);
    return (key: string) => {
      const id = find(key)?.id;
      return id && ids.has(id) ? id : undefined;
    };
  }, [data, all]);
  const sig = useSyncExternalStore(
    feed?.watch ?? none,
    () => statesOf(feed?.frame() ?? null, all, rowOf, drawn),
    () => "",
  );
  const hoverKey = useSyncExternalStore(feed?.watch ?? none, feed?.hover ?? nothing, nothing);
  const hovered = hoverKey ? rowOf(hoverKey) : undefined;
  const states = useMemo(() => new Map(sig ? sig.split(",").map((x) => x.split("=") as [string, string]) : []), [sig]);
  const [ticks, setTicks] = useTicks(kitKey(step));
  const [peek, setPeek] = useState<string | null>(null);
  const strip = useRef<HTMLUListElement>(null);
  // The tile going in now is kept in sight on a phone's strip.
  const now = all.find((r) => states.get(r.id)?.startsWith("now"))?.id;
  useEffect(() => {
    const ul = strip.current;
    const li = now && ul?.querySelector<HTMLElement>(`[data-tile="${now}"]`);
    if (!ul || !li || ul.scrollWidth <= ul.clientWidth) return;
    ul.scrollTo({ left: li.offsetLeft - ul.clientWidth / 2 + li.clientWidth / 2, behavior: "smooth" });
  }, [now]);
  if (!all.length) return null;
  const have = (r: TrayRow) => done || isIn(r) || (!r.waits && ticks.has(idOf(r)));
  const count = all.filter(have).length;
  const here = all.filter((r) => !have(r) && !r.waits);
  const full = count === all.length;
  const peeked = all.find((r) => r.id === peek);
  return (
    <section className={`border-t border-white/10 px-2 pt-2 ${slim ? "pb-1 @3xl:pb-2.5" : "pb-2.5"}`} aria-label="Parts">
      <div className={`min-h-8 ${slim ? "hidden @3xl:flex" : "flex"} items-center gap-2 px-1 text-white`}>
        <h3 className="text-sm font-semibold">Parts</h3>
        <span className={`rounded-full px-2 text-xs font-bold tabular-nums ${full ? "bg-emerald-500/25 text-emerald-300" : "bg-white/10 text-white/80"}`} title="Here">{`${count}/${all.length}`}</span>
        <span className="flex-1" />
        {!done && here.length > 1 && (
          <button type="button" className="press rounded px-1.5 text-xs font-semibold text-sky-300 hover:bg-white/10 pointer-coarse:min-h-9" onClick={() => setTicks(here.map(idOf), true)}>
            All here
          </button>
        )}
        {!done && !here.length && all.some((r) => ticks.has(idOf(r))) && (
          <button type="button" className="press rounded px-1.5 text-xs font-semibold text-white/60 hover:bg-white/10 pointer-coarse:min-h-9" onClick={() => setTicks(all.map(idOf), false)}>
            Clear ticks
          </button>
        )}
      </div>
      <ul ref={strip} className={`flex gap-2 overflow-x-auto px-1 pb-1 ${slim ? "pt-1 [scrollbar-width:none] @3xl:mt-1 @3xl:flex-wrap @3xl:overflow-visible" : "mt-1.5 [scrollbar-width:thin] sm:flex-wrap sm:overflow-visible"}`}>
        {all.map((r) => {
          const [state, there] = (states.get(r.id) ?? "plain:0").split(":") as [State, string];
          const on = have(r);
          const screw = rows.screws.includes(r);
          return (
            <li
              key={r.id}
              data-tile={r.id}
              onPointerEnter={(e) => e.pointerType === "mouse" && onLight?.(r.id)}
              onPointerLeave={() => onLight?.(null)}
              style={state === "now" ? { borderColor: NEW_PART, boxShadow: `0 0 0 1px ${NEW_PART}, 0 6px 18px -6px ${NEW_PART}` } : undefined}
              className={`relative flex ${slim ? "w-16 p-0.5 @3xl:w-[6.5rem] @3xl:p-1.5" : "w-[6.5rem] p-1.5"} shrink-0 flex-col rounded-lg border bg-white/[0.06] text-white transition-[transform,opacity,border-color] duration-200 ${state === "now" ? "-translate-y-0.5" : ""} ${hovered === r.id ? "border-white/70" : "border-white/10"} ${state === "in" ? "opacity-55" : ""}`}
            >
              <button type="button" onClick={() => setPeek(r.id)} className="press flex flex-col items-stretch gap-1 text-left" aria-label={`${r.name}, ${r.qty}`}>
                <span data-thumb className={`relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-md bg-white/90 transition-[filter] ${state === "in" ? "grayscale" : ""}`}>
                  {r.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
                    <img src={r.thumbUrl} alt="" className="h-full w-full object-contain p-1" loading="lazy" />
                  ) : (
                    <Icon name={screw ? "screw" : "box"} className="h-6 w-6 text-slate-500" />
                  )}
                  <span className="absolute right-1 bottom-0.5 rounded bg-black/70 px-1 text-sm font-bold text-white tabular-nums">
                    {state === "some" || state === "now" ? `${there}/${r.qty}` : `×${r.qty}`}
                  </span>
                </span>
                <span translate="no" className={`${slim ? "line-clamp-1 px-0.5 text-[0.6875rem] @3xl:line-clamp-2 @3xl:min-h-[2lh] @3xl:px-0 @3xl:text-xs" : "line-clamp-2 min-h-[2lh] text-xs"} leading-tight font-medium break-words`}>{r.name}</span>
              </button>
              {r.waits ? (
                <span className="mt-0.5 flex items-center gap-1 truncate text-[0.6875rem] font-semibold text-amber-300 first-letter:uppercase" title={r.waits}>
                  <Icon name="clock" className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{r.waits}</span>
                </span>
              ) : (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  aria-label={`${r.name} is here`}
                  disabled={done || isIn(r)}
                  onClick={() => setTicks([idOf(r)], !on)}
                  className="press absolute -top-1.5 -left-1.5 flex h-7 w-7 items-center justify-center pointer-coarse:h-9 pointer-coarse:w-9"
                >
                  <span className={`flex h-5 w-5 items-center justify-center rounded-md border-2 shadow transition-colors ${on ? (isIn(r) ? "border-purple-500 bg-purple-500 text-white" : "border-emerald-500 bg-emerald-500 text-white") : "border-white/50 bg-[#151925]"}`}>
                    {on && <Icon name="check" className="h-3.5 w-3.5 animate-pop" />}
                  </span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {peeked && <PartPeek part={peeked} qty={peeked.qty} need={done ? null : oneNeed(peeked.needs)} canWork={canWork} onClose={() => setPeek(null)} />}
    </section>
  );
}

// The pictures on their way out of the tray, over the whole of the picture and the tray, and a name tag
// beside each part while it goes in. `stage`: the 3D view the film's px are in.
type Flying =
  | { kind: "tag"; id: string; name: string; x: number; y: number }
  | { kind: "pic"; id: string; url: string | null; screw: boolean; x: number; y: number; w: number; fade: number };

function flyingOf(frame: FilmFrame | null, box: DOMRect, stage: DOMRect, frameEl: HTMLElement, rowOf: (key: string) => TrayRow | undefined, screws: ReadonlySet<string>): Flying[] {
  if (!frame) return [];
  const ox = stage.left - box.left;
  const oy = stage.top - box.top;
  return frame.going.flatMap((g, n): Flying[] => {
    const row = rowOf(g.keys[0]);
    if (!row) return [];
    const id = g.keys.join();
    if (g.fly >= 1) {
      if (!g.at || n > 2) return [];
      // Its name over it while it goes in, inside the view.
      const x = Math.min(stage.width - 8, Math.max(8, g.at[0]));
      const y = Math.max(26, g.at[1] - Math.max(18, g.r * 0.6) - 10);
      return [{ kind: "tag", id, name: row.name, x: ox + x, y: oy + y }];
    }
    if (!g.from) return [];
    const tile = frameEl.querySelector<HTMLElement>(`[data-tile="${row.id}"] [data-thumb]`)?.getBoundingClientRect();
    if (!tile) return [];
    // Out of the tile, up in an arc, down to where its way in begins; there it fades as the 3D part grows.
    const k = ease(Math.min(1, g.fly / 0.72));
    const sx = tile.left - box.left + tile.width / 2;
    const sy = tile.top - box.top + tile.height / 2;
    const tx = ox + Math.min(stage.width, Math.max(0, g.from[0]));
    const ty = oy + Math.min(stage.height, Math.max(0, g.from[1]));
    const end = Math.max(44, Math.min(104, g.r * 1.2)); // about its size there, but still a picture to read
    return [
      {
        kind: "pic",
        id,
        url: row.thumbUrl,
        screw: screws.has(row.id),
        w: tile.width + (end - tile.width) * k,
        x: sx + (tx - sx) * k,
        y: sy + (ty - sy) * k - Math.sin(Math.PI * k) * Math.min(60, Math.abs(ty - sy) * 0.25),
        fade: 1 - ease((g.fly - 0.55) / 0.45),
      },
    ];
  });
}

export function Flyers({ data, feed, frameRef, stageRef, rows }: { data: AssemblyData; feed: FilmFeed; frameRef: React.RefObject<HTMLElement | null>; stageRef: React.RefObject<HTMLElement | null>; rows: { parts: TrayRow[]; screws: TrayRow[] } }) {
  const [list, setList] = useState<Flying[]>([]);
  const { rowOf, screws } = useMemo(() => {
    const byId = new Map([...rows.parts, ...rows.screws].map((r) => [r.id, r]));
    const find = partFinder(data);
    return { rowOf: (key: string) => byId.get(find(key)?.id ?? ""), screws: new Set(rows.screws.map((r) => r.id)) };
  }, [data, rows]);
  useEffect(() => {
    const draw = () => {
      const el = frameRef.current;
      const st = stageRef.current;
      const next = el && st ? flyingOf(feed.frame(), el.getBoundingClientRect(), st.getBoundingClientRect(), el, rowOf, screws) : [];
      setList((was) => (was.length || next.length ? next : was));
    };
    draw();
    return feed.watch(draw);
  }, [feed, frameRef, stageRef, rowOf, screws]);
  if (!list.length) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden" aria-hidden>
      {list.map((f) =>
        f.kind === "tag" ? (
          <span key={f.id} translate="no" dir="auto" className="absolute max-w-[14rem] -translate-x-1/2 -translate-y-full truncate rounded-md px-2 py-0.5 text-xs font-semibold text-white shadow-lg" style={{ left: f.x, top: f.y, background: NEW_PART }}>
            {f.name}
          </span>
        ) : (
          <span
            key={f.id}
            className="absolute flex items-center justify-center overflow-hidden rounded-md bg-white/90"
            style={{ left: f.x - f.w / 2, top: f.y - (f.w * 0.75) / 2, width: f.w, height: f.w * 0.75, opacity: f.fade, boxShadow: `0 0 0 2px ${NEW_PART}, 0 10px 24px -8px rgba(0,0,0,.6)` }}
          >
            {f.url ? (
              // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
              <img src={f.url} alt="" className="h-full w-full object-contain p-1" />
            ) : (
              <Icon name={f.screw ? "screw" : "box"} className="h-1/2 w-1/2 text-slate-500" />
            )}
          </span>
        ),
      )}
    </div>
  );
}

// While the film swings round a build that is turned over (StepShot.turn): a sign in the middle, so the
// swing reads as "turn it over", not as the camera wandering off.
export function TurnSign({ feed }: { feed: FilmFeed }) {
  const [k, setK] = useState<number | null>(null);
  useEffect(() => {
    const read = () => setK(feed.frame()?.turn ?? null);
    read();
    return feed.watch(read);
  }, [feed]);
  if (k === null) return null;
  const show = Math.min(1, k * 6, (1 - k) * 5);
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center" aria-hidden>
      <span className="flex items-center gap-2 rounded-full px-4 py-2 text-lg font-bold text-white shadow-xl" style={{ background: NEW_PART, opacity: show, transform: `scale(${0.9 + show * 0.1})` }}>
        <span className="flex" style={{ transform: `rotate(${k * 360}deg)` }}>
          <Icon name="turn" className="h-5 w-5" />
        </span>
        <span>Turn it over</span>
      </span>
    </div>
  );
}
