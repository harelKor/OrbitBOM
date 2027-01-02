"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { initials } from "@/components/ui/Avatar";
import { BRIDGE, type Picked, type PinMark, type Place } from "@/lib/panel/bridge";
import { diameterIn, holeNote } from "@/lib/panel/holes";
import { followOpen, rowsFor, type Live, type LiveComment, type LiveRow } from "@/lib/panel/live";
import { Close } from "./Close";
import { Comment } from "./comments/Comment";
import { PartComments } from "./comments/PartComments";
import { Write } from "./comments/Write";
import { LinksLine } from "./links/LinksLine";
import { Neighbours } from "./neighbours/Neighbours";
import { RobotSystems } from "./robot/RobotSystems";
import type { StripProps } from "./strip";
import { PART_CLOSED } from "../part/closed";
import { Tools } from "./Tools";
import { useBridge, type Bridge } from "./useBridge";
import { useCheckHoles, type Checked } from "./useCheckHoles";
import { useOver } from "./useOver";

const REFRESH_MS = 30_000;
type Answer = { for: string; live: Live | null; signedOut?: boolean; failed?: boolean };

// What OrbitParts knows about the open tab: read when the tab changes, every 30 s while it's in sight, and when the
// window may have changed something.
function useLive(place: Place | null, again: number) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [turn, setTurn] = useState(0);
  const word = useRef<{ for: string; word: string } | null>(null);
  const reload = useCallback(() => setTurn((n) => n + 1), []);
  const key = place && place.kind !== "other" ? `${place.did}/${place.wvm}/${place.wvmid}/${place.eid}` : null;
  const studios = place?.studios.join() ?? "";

  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && reload(), REFRESH_MS);
    return () => clearInterval(t);
  }, [reload]);

  useEffect(() => {
    if (!key) return;
    let live = true;
    const [did, wvm, wvmid, eid] = key.split("/");
    const at = `${key} ${studios}`;
    fetch("/api/panel/live", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ did, wvm, wvmid, eid, studios: studios ? studios.split(",") : [], have: word.current?.for === at ? word.current.word : undefined }),
    })
      .then(async (res) => {
        if (!live) return;
        if (res.status === 401) {
          word.current = null;
          return setAnswer({ for: key, live: null, signedOut: true });
        }
        if (!res.ok) throw new Error(String(res.status));
        const r = (await res.json()) as Live;
        // The same as it has: nothing to draw again.
        if (!live || (word.current?.for === at && word.current.word === r.word)) return;
        word.current = { for: at, word: r.word };
        setAnswer({ for: key, live: r });
      })
      // What's on screen stays while the site or the Wi-Fi is down.
      .catch(() => live && setAnswer((a) => (a?.for === key && a.live ? a : { for: key, live: null, failed: true })));
    return () => {
      live = false;
    };
  }, [key, studios, again, turn]);

  return { answer: answer?.for === key ? answer : null, reload };
}

// The open tab's parts, read from the page itself (no calls of the team's), so a part under a new id is still found.
function useOpenParts({ bridge, place, again, ask }: Bridge, live: Live | null, picked: string | null): Live | null {
  const [open, setOpen] = useState<{ eid: string; parts: { key: string; name: string }[] } | null>(null);
  const unknown = picked && open && !open.parts.some((p) => p.key === picked) ? picked : null; // put in since
  useEffect(() => {
    if (bridge < 2 || !place || place.kind === "other" || !live?.robot) return;
    let on = true;
    (place.kind === "assembly" ? ask("copies", {}) : ask("parts").then((list) => list.map((p) => ({ key: `${place.did}:${place.eid}:${p.partId}`, name: p.name }))))
      .then((parts) => on && setOpen({ eid: place.eid, parts }))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [bridge, place, live, again, ask, unknown]);
  return useMemo(() => (live && open && open.eid === place?.eid ? followOpen(live, open.parts) : live), [live, open, place?.eid]);
}

const pinned = (c: LiveComment) => !!(c.partKey || c.world);
const round = (n: number) => String(Math.round(n * 1000) / 1000);
const BUSY: Record<NonNullable<LiveRow["busy"]>["kind"], (b: NonNullable<LiveRow["busy"]>) => string> = {
  making: (b) => `In ${b.where} now${b.n ? `, ${b.n} made` : ""}. A change here means making it again.`,
  made: (b) => `${b.n} already made. A change here means making it again.`,
  ordered: (b) => `${b.n} on order.`,
};

export function LiveStrip() {
  const b = useBridge();
  const { place, items, measure, pin, again, popped, tell, ask } = b;
  const beside = b.bridge >= 3; // a comment opens beside its pin
  const { answer, reload } = useLive(place, again);
  const one = items.length === 1 && items[0].kind !== "other" ? items[0] : null;
  const live = useOpenParts(b, answer?.live ?? null, one?.key ?? null);
  const [writing, setWriting] = useState<{ on: Picked | null } | null>(null);
  const [neighbours, setNeighbours] = useState(false);
  const [tools, setTools] = useState(false);
  const [openComment, setOpenComment] = useState<string | null>(null);
  const [turn, setTurn] = useState(false); // the model turns to it: opened from a list
  const [holes, setHoles] = useState<Checked | null>(null);
  const [listing, setListing] = useState(false); // the holes' list over the picked part
  const [big, setBig] = useState(false); // a picture is open
  const [part, setPart] = useState<string | null>(null); // the part whose window is open over the model
  useOver(!!part);
  const checked = (c: Checked) => {
    setHoles(c);
    setListing(true);
    setOpenComment(null);
  };
  const check = useCheckHoles(ask, checked);

  // A pin pressed opens its comment, pressed again it closes; so does picking something else (beside its pin, the
  // comment's own frame does that).
  const [seenPin, setSeenPin] = useState(pin);
  if (pin !== seenPin) {
    setSeenPin(pin);
    const hole = !!pin?.id.startsWith("hole:");
    setListing(hole);
    setOpenComment(pin && !hole && !(beside && pin.id === openComment) ? pin.id : null);
    setTurn(!beside);
  }
  const pickedNow = one ? `${one.key} ${one.world?.join()}` : "";
  const [seenPick, setSeenPick] = useState(pickedNow);
  if (pickedNow !== seenPick) {
    setSeenPick(pickedNow);
    if (pickedNow) {
      // An open comment picks its own part or edge: that keeps it open.
      const c = live?.comments.find((x) => x.id === openComment);
      if (!c || (!(beside && pinned(c)) && c.partKey !== one?.key && !c.anchors.some((a) => a.key === one?.key))) setOpenComment(null);
      setListing(false);
    }
  }
  const eid = place?.eid ?? null;
  const [seenTab, setSeenTab] = useState(eid);
  if (eid !== seenTab) {
    setSeenTab(eid);
    setWriting(null);
    setTools(false);
    setHoles(null);
    setListing(false);
    setOpenComment(null);
    setPart(null);
  }

  // Its window was closed: what was changed there shows here at once.
  useEffect(() => {
    if (!part) return;
    const heard = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.data?.orbitparts !== PART_CLOSED) return;
      setPart(null);
      reload();
      tell({ type: "again" });
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, [part, reload, tell]);

  // Alt+M: a comment on what's picked.
  useEffect(() => tell({ type: "keys", keys: ["KeyM"] }), [tell, place]);
  const [seenKey, setSeenKey] = useState(b.key);
  if (b.key !== seenKey) {
    setSeenKey(b.key);
    if (b.key?.key === "KeyM" && live?.robot && !writing) setWriting({ on: one });
  }

  // The frame is exactly as big as what's in it; for a picture, nearly the whole screen.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || !place) return;
    if (big || part) return tell({ type: "size", w: 1e5, h: 1e5, full: true });
    const send = () => tell({ type: "size", w: Math.ceil(el.offsetWidth), h: Math.ceil(el.offsetHeight) });
    const watch = new ResizeObserver(send);
    watch.observe(el);
    send();
    return () => watch.disconnect();
  }, [tell, place, big, part]);

  useEffect(() => {
    tell({ type: "marks", marks: Object.entries(live?.rows ?? {}).flatMap(([key, rows]) => (rows[0].color ? [{ key, color: rows[0].color }] : [])) });
  }, [live, tell]);
  const pins = useMemo<PinMark[]>(
    () => [
      ...(live?.comments ?? [])
        .filter(pinned)
        .map((c) => ({ id: c.id, key: c.partKey, world: c.world, local: c.local, text: initials(c.author ?? "?"), color: c.color })),
      ...(holes?.odd ?? []).flatMap((h, i) => h.at.map((at, k) => ({ id: `hole:${i}:${k}`, key: place ? `${place.did}:${place.eid}:${h.partId}` : null, world: null, local: at, text: `Ø${round(h.d)}`, color: "#b45309" }))),
    ],
    [live, holes, place],
  );
  useEffect(() => tell({ type: "pins", pins }), [pins, tell]);

  const query = place ? new URLSearchParams({ server: place.server, documentId: place.did, workspaceOrVersion: place.wvm === "v" ? "v" : "w", workspaceOrVersionId: place.wvmid, elementId: place.eid, ...(place.kind === "partstudio" ? { kind: "partstudio" } : {}) }).toString() : "";
  const home = () => tell({ type: "open", path: `/onshape/panel?${query}` });
  const owner = live?.robot ? (live.link?.systemId ? `systemId=${live.link.systemId}` : `robotId=${live.robot.id}`) : null;
  const allCommentsAt = `/onshape/panel/comments?${query}&${owner}${live?.link?.model === "basepart" ? "&model=basepart" : ""}`;

  const comment = openComment ? live?.comments.find((c) => c.id === openComment) : undefined;
  const there = beside && !!comment && pinned(comment);
  useEffect(() => {
    if (beside) tell({ type: "pop", data: there && live ? { c: comment!, live, query, all: allCommentsAt, turn } : null });
  }, [beside, there, comment, live, query, allCommentsAt, turn, tell]);
  const [seenPopped, setSeenPopped] = useState(popped);
  if (popped !== seenPopped) {
    setSeenPopped(popped);
    setOpenComment(null);
  }

  if (!place || place.kind === "other") return null;
  const d = one ? diameterIn(measure) : null;
  const rows = one?.key && live ? rowsFor(live, one.key, one.name) : [];

  const openFromList = (id: string) => {
    setOpenComment(id);
    setTurn(true);
  };
  const strip: StripProps = { b, live, query, reload, big: setBig };
  const wholeRobot = live?.link?.model === "final" && !live.link.systemId;
  // Opens a page of the panel on this tab. The window's own pages are found in Tools.
  const openPage = (page: string) => tell({ type: "open", path: `/onshape/panel/${page}?${query}${owner ? `&${owner}` : ""}${live?.link?.model === "basepart" ? "&model=basepart" : ""}` });

  return (
    <div ref={box} className={`${(writing && live?.robot) || (comment && !there) ? "w-130" : "w-85"} bg-surface text-sm text-fg`} data-onshape-panel>
      {part && <iframe src={`/onshape/panel/part?${new URLSearchParams({ id: part, ...(document.documentElement.dataset.theme === "dark" ? { dark: "1" } : {}) })}`} title="Part" allow="clipboard-write; fullscreen" className="fixed inset-0 z-50 h-full w-full border-0" />}
      <Neighbours {...strip} open={neighbours} onClose={() => setNeighbours(false)} />
      {writing && live?.robot ? (
        <Write {...strip} live={live} picked={writing.on} onClose={() => setWriting(null)} />
      ) : comment && !there ? (
        <Comment {...strip} c={comment} onAll={() => tell({ type: "open", path: allCommentsAt })} onClose={() => setOpenComment(null)} />
      ) : holes && (listing || !one) ? (
        <Holes checked={holes} onClose={() => setHoles(null)} />
      ) : one && (rows.length > 0 || d !== null || live?.robot) ? (
        <div className="space-y-2 border-b border-line p-3">
          {rows.length > 0 ? <PartLines rows={rows} onOpen={setPart} /> : live?.robot && one.key && <p className="text-muted">Not in {live.robot.label ?? live.robot.name}&apos;s BOM.</p>}
          {d !== null && <HoleLine d={d} />}
          {live?.robot && one.key && <PartComments list={live.comments.filter((c) => c.partKey === one.key)} onOpen={openFromList} onWrite={() => setWriting({ on: one })} />}
        </div>
      ) : null}
      {b.bridge >= 2 && (wholeRobot ? <RobotSystems {...strip} hidden={!!writing || (!!comment && !there)} /> : !writing && (!comment || there) && <LinksLine {...strip} />)}
      {b.bridge > 0 && b.bridge < BRIDGE && (
        <p className="border-b border-line px-3 py-2 text-xs">
          A new copy of this extension is out.{" "}
          <a href="/extension" target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">
            Get it
          </a>
        </p>
      )}
      {(check.at !== null || check.failed) && (
        <p className={`border-b border-line px-3 py-2 text-xs tabular-nums ${check.failed ? "text-bad" : "text-muted"}`}>{check.failed ? "Couldn't read the holes. Try again." : check.at ? `Checking holes, part ${check.at}…` : "Checking holes…"}</p>
      )}
      {tools && !answer?.signedOut && (
        <Tools
          full={b.bridge >= 2}
          holes={place.kind === "partstudio" ? { one: !!one?.key, run: () => void check.run(one?.key ? one.key.slice(one.key.lastIndexOf(":") + 1) : null) } : null}
          live={live}
          neighbours={neighbours}
          onNeighbours={() => setNeighbours((x) => !x)}
          onPage={openPage}
          onClose={() => setTools(false)}
        />
      )}
      <div className="flex min-h-11 items-center gap-2 ps-3 pe-1.5">
        <button onClick={home} className="flex min-w-0 flex-1 items-center gap-1.5 text-start font-semibold hover:text-accent" title={`${live?.robot ? `${live.robot.label ?? live.robot.name} · ${live.systemName ?? "Whole robot"}. ` : ""}Open OrbitParts here (Alt+O)`}>
          {answer?.signedOut ? (
            <span className="text-accent">Sign in to OrbitParts</span>
          ) : live?.robot ? (
            <>
              {live.robot.label && (
                <span translate="no" className="shrink-0 rounded bg-accent px-1.5 py-0.5 text-xs text-white">
                  {live.robot.label}
                </span>
              )}
              <span translate="no" dir="auto" className="truncate">
                {live.systemName ?? (live.robot.label ? "Whole robot" : live.robot.name)}
              </span>
            </>
          ) : (
            <span className="text-accent">OrbitParts</span>
          )}
          {answer?.failed && <span className="truncate text-xs font-normal text-muted">not answering</span>}
        </button>
        {live?.robot && !writing && (
          <button onClick={() => setWriting({ on: one })} className="btn h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]" title="Write a comment (Alt+M)">
            Comment
          </button>
        )}
        {b.bridge >= 1 && !answer?.signedOut && (
          <button onClick={() => setTools((o) => !o)} aria-expanded={tools} className={`btn h-8 shrink-0 px-2.5 text-xs active:scale-[0.98] ${tools ? "border-accent text-accent" : ""}`}>
            Tools
          </button>
        )}
      </div>
    </div>
  );
}

function PartLines({ rows, onOpen }: { rows: LiveRow[]; onOpen: (id: string) => void }) {
  const r = rows[0];
  return (
    <div className="flex gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element -- a signed link, already small */}
      {r.thumbUrl && <img src={r.thumbUrl} alt="" onClick={() => onOpen(r.id)} className="size-12 shrink-0 cursor-pointer rounded-md border border-line bg-white object-contain hover:border-accent/60" />}
      <div className="min-w-0 flex-1 space-y-1">
        <button type="button" onClick={() => onOpen(r.id)} translate="no" dir="auto" className="block max-w-full truncate text-start font-semibold hover:text-accent hover:underline" title="Open this part's window here">
          {r.name}
        </button>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1 font-semibold text-fg-2">
            <span className="size-2.5 rounded-full ring-1 ring-black/20" style={{ background: r.color ?? "#cbd5e1" }} />
            {r.status}
          </span>
          <span className="tabular-nums">{r.made ? `${r.made} of ${r.quantity} made` : `${r.quantity} needed`}</span>
          {r.material && <span translate="no">{r.material}</span>}
        </p>
        {r.busy && <p className={`text-xs font-semibold ${r.busy.kind === "ordered" ? "text-info" : "text-warn"}`}>{BUSY[r.busy.kind](r.busy)}</p>}
        {rows.length > 1 && (
          <p className="truncate text-xs text-muted">
            Also in <span translate="no">{[...new Set(rows.slice(1).map((x) => x.systemName))].join(", ")}</span>
          </p>
        )}
      </div>
    </div>
  );
}

function HoleLine({ d }: { d: number }) {
  const note = holeNote(d);
  if (!note) return null;
  if (note.fits)
    return (
      <p className="text-xs">
        <b className="tabular-nums">Ø{round(d)}</b> <span className="text-ok">{note.fits.what}</span>
      </p>
    );
  return (
    <div className="text-xs">
      <b className="text-warn tabular-nums">Ø{round(d)} isn&apos;t one of our sizes</b>
      {note.near!.map((s) => (
        <p key={s.mm} className="text-fg-2">
          <span className="tabular-nums">Ø{s.mm}</span> {s.what}
        </p>
      ))}
    </div>
  );
}

function Holes({ checked, onClose }: { checked: Checked; onClose: () => void }) {
  const holes = `${checked.seen} ${checked.seen === 1 ? "hole" : "holes"}`;
  return (
    <div className="space-y-2 border-b border-line p-3 text-xs">
      <div className="flex items-center gap-2">
        <b className={checked.odd.length ? "text-warn" : "text-ok"}>
          {checked.odd.length ? `${checked.odd.reduce((n, h) => n + h.at.length, 0)} of ${holes} nearly one of our sizes` : checked.seen ? `${holes}, none nearly one of our sizes` : "No round holes here"}
        </b>
        <Close onClose={onClose} />
      </div>
      <ul className="max-h-60 space-y-1.5 overflow-y-auto">
        {checked.odd.map((h) => (
          <li key={`${h.partId} ${h.d}`}>
            <b translate="no">{h.name}</b>: {h.at.length > 1 ? `${h.at.length} × ` : ""}
            <span className="tabular-nums">Ø{round(h.d)}</span>
            {h.near.map((s) => (
              <span key={s.mm} className="block text-muted">
                <span className="tabular-nums">Ø{s.mm}</span> {s.what}
              </span>
            ))}
          </li>
        ))}
      </ul>
      {checked.unread.length > 0 && (
        <p className="text-bad">
          Couldn&apos;t read <span translate="no">{checked.unread.join(", ")}</span>.
        </p>
      )}
    </div>
  );
}
