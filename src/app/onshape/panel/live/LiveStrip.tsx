"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { initials } from "@/components/ui/Avatar";
import type { Picked, PinMark, Place } from "@/lib/panel/bridge";
import { diameterIn, holeNote, oddHoles, type OddHole } from "@/lib/panel/holes";
import { followOpen, rowsFor, type Live, type LiveRow } from "@/lib/panel/live";
import { Close } from "./Close";
import { Comment } from "./comments/Comment";
import { PartComments } from "./comments/PartComments";
import { Write } from "./comments/Write";
import { LinksLine } from "./links/LinksLine";
import { Neighbours } from "./neighbours/Neighbours";
import { RobotLine } from "./robot/RobotLine";
import type { StripProps } from "./strip";
import { Tools } from "./Tools";
import { useBridge, type Bridge } from "./useBridge";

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

const round = (n: number) => String(Math.round(n * 1000) / 1000);
const BUSY: Record<NonNullable<LiveRow["busy"]>["kind"], (b: NonNullable<LiveRow["busy"]>) => string> = {
  making: (b) => `In ${b.where} now${b.n ? `, ${b.n} made` : ""}. A change here means making it again.`,
  made: (b) => `${b.n} already made. A change here means making it again.`,
  ordered: (b) => `${b.n} on order.`,
};

export function LiveStrip() {
  const b = useBridge();
  const { place, items, measure, pin, again, tell, ask } = b;
  const { answer, reload } = useLive(place, again);
  const one = items.length === 1 && items[0].kind !== "other" ? items[0] : null;
  const live = useOpenParts(b, answer?.live ?? null, one?.key ?? null);
  const [writing, setWriting] = useState<{ on: Picked | null } | null>(null);
  const [neighbours, setNeighbours] = useState(false);
  const [openComment, setOpenComment] = useState<string | null>(null);
  const [holes, setHoles] = useState<Checked | null>(null);
  const [listing, setListing] = useState(false); // the holes' list over the picked part

  // A pin pressed opens its comment; picking something else closes it.
  const [seenPin, setSeenPin] = useState(pin);
  if (pin !== seenPin) {
    setSeenPin(pin);
    const hole = !!pin?.id.startsWith("hole:");
    setListing(hole);
    setOpenComment(pin && !hole ? pin.id : null);
  }
  const pickedNow = one ? `${one.key} ${one.world?.join()}` : "";
  const [seenPick, setSeenPick] = useState(pickedNow);
  if (pickedNow !== seenPick) {
    setSeenPick(pickedNow);
    if (pickedNow) {
      // An open comment picks its own part or edge: that keeps it open.
      const c = live?.comments.find((x) => x.id === openComment);
      if (!c || (c.partKey !== one?.key && !c.anchors.some((a) => a.key === one?.key))) setOpenComment(null);
      setListing(false);
    }
  }
  const eid = place?.eid ?? null;
  const [seenTab, setSeenTab] = useState(eid);
  if (eid !== seenTab) {
    setSeenTab(eid);
    setWriting(null);
    setHoles(null);
    setListing(false);
    setOpenComment(null);
  }

  // Alt+M: a comment on what's picked.
  useEffect(() => tell({ type: "keys", keys: ["KeyM"] }), [tell, place]);
  const [seenKey, setSeenKey] = useState(b.key);
  if (b.key !== seenKey) {
    setSeenKey(b.key);
    if (b.key?.key === "KeyM" && live?.robot && !writing) setWriting({ on: one });
  }

  // The frame is exactly as big as what's in it.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || !place) return;
    const send = () => tell({ type: "size", w: Math.ceil(el.offsetWidth), h: Math.ceil(el.offsetHeight) });
    const watch = new ResizeObserver(send);
    watch.observe(el);
    send();
    return () => watch.disconnect();
  }, [tell, place]);

  useEffect(() => {
    tell({ type: "marks", marks: Object.entries(live?.rows ?? {}).flatMap(([key, rows]) => (rows[0].color ? [{ key, color: rows[0].color }] : [])) });
  }, [live, tell]);
  const pins = useMemo<PinMark[]>(
    () => [
      ...(live?.comments ?? [])
        .filter((c) => c.partKey || c.world)
        .map((c) => ({ id: c.id, key: c.partKey, world: c.world, local: c.local, text: initials(c.author ?? "?"), color: c.color })),
      ...(holes?.odd ?? []).flatMap((h, i) => h.at.map((at, k) => ({ id: `hole:${i}:${k}`, key: place ? `${place.did}:${place.eid}:${h.partId}` : null, world: null, local: at, text: `Ø${round(h.d)}`, color: "#b45309" }))),
    ],
    [live, holes, place],
  );
  useEffect(() => tell({ type: "pins", pins }), [pins, tell]);

  const query = place ? new URLSearchParams({ server: place.server, documentId: place.did, workspaceOrVersion: place.wvm === "v" ? "v" : "w", workspaceOrVersionId: place.wvmid, elementId: place.eid, ...(place.kind === "partstudio" ? { kind: "partstudio" } : {}) }).toString() : "";
  const home = () => tell({ type: "open", path: `/onshape/panel?${query}` });
  const owner = live?.robot ? (live.link?.systemId ? `systemId=${live.link.systemId}` : `robotId=${live.robot.id}`) : null;
  const allComments = () => tell({ type: "open", path: `/onshape/panel/comments?${query}&${owner}${live?.link?.model === "basepart" ? "&model=basepart" : ""}` });

  if (!place || place.kind === "other") return null;
  const checked = (c: Checked) => {
    setHoles(c);
    setListing(true);
    setOpenComment(null);
  };
  const comment = openComment ? live?.comments.find((c) => c.id === openComment) : undefined;
  const d = one ? diameterIn(measure) : null;
  const rows = one?.key && live ? rowsFor(live, one.key, one.name) : [];

  const strip: StripProps = { b, live, query, reload };
  const wholeRobot = live?.link?.model === "final" && !live.link.systemId;
  // Opens a page of the panel on this tab. The window's own pages are found in Tools.
  const openPage = (page: string) => tell({ type: "open", path: `/onshape/panel/${page}?${query}${owner ? `&${owner}` : ""}${live?.link?.model === "basepart" ? "&model=basepart" : ""}` });

  return (
    <div ref={box} className="w-85 bg-surface text-sm text-fg" data-onshape-panel>
      <Neighbours {...strip} open={neighbours} onClose={() => setNeighbours(false)} />
      {writing && live?.robot ? (
        <Write {...strip} live={live} picked={writing.on} onClose={() => setWriting(null)} />
      ) : comment ? (
        <Comment {...strip} c={comment} onAll={allComments} onClose={() => setOpenComment(null)} />
      ) : holes && (listing || !one) ? (
        <Holes checked={holes} onClose={() => setHoles(null)} />
      ) : one && (rows.length > 0 || d !== null || live?.robot) ? (
        <div className="space-y-2 border-b border-line p-3">
          {rows.length > 0 ? <PartLines rows={rows} /> : live?.robot && one.key && <p className="text-muted">Not in {live.robot.label ?? live.robot.name}&apos;s BOM.</p>}
          {d !== null && <HoleLine d={d} />}
          {live?.robot && one.key && <PartComments list={live.comments.filter((c) => c.partKey === one.key)} onOpen={setOpenComment} onWrite={() => setWriting({ on: one })} />}
        </div>
      ) : null}
      {b.bridge >= 2 && !writing && !comment && (wholeRobot ? <RobotLine {...strip} /> : <LinksLine {...strip} />)}
      {b.bridge === 1 && (
        <p className="border-b border-line px-3 py-2 text-xs">
          A new copy of this extension is out.{" "}
          <a href="/extension" target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">
            Get it
          </a>
        </p>
      )}
      <div className="flex min-h-10 flex-wrap items-center gap-2 px-3 py-1.5">
        <button onClick={home} className="min-w-0 flex-1 truncate text-start font-semibold text-accent hover:underline" title="Open OrbitParts here (Alt+O)">
          {answer?.signedOut ? "Sign in to OrbitParts" : "OrbitParts"}
          {live?.robot && (
            <span className="font-normal text-muted">
              {" · "}
              <span translate="no">
                {live.robot.label ?? live.robot.name}
                {live.systemName ? ` · ${live.systemName}` : ""}
              </span>
            </span>
          )}
          {answer?.failed && <span className="font-normal text-muted"> · not answering</span>}
        </button>
        {place.kind === "partstudio" && <CheckHoles only={one?.key ? one.key.slice(one.key.lastIndexOf(":") + 1) : null} ask={ask} onDone={checked} />}
        {live?.robot && !writing && (
          <button onClick={() => setWriting({ on: one })} className="btn h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]" title="Write a comment (Alt+M)">
            Comment
          </button>
        )}
        {b.bridge >= 2 && !answer?.signedOut && <Tools live={live} wholeRobot={wholeRobot} neighbours={neighbours} onNeighbours={() => setNeighbours((x) => !x)} onPage={openPage} />}
      </div>
    </div>
  );
}

function PartLines({ rows }: { rows: LiveRow[] }) {
  const r = rows[0];
  return (
    <div className="flex gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element -- a signed link, already small */}
      {r.thumbUrl && <img src={r.thumbUrl} alt="" className="size-12 shrink-0 rounded-md border border-line bg-white object-contain" />}
      <div className="min-w-0 flex-1 space-y-1">
        <a href={r.href} target="_blank" rel="noreferrer" translate="no" dir="auto" className="block truncate font-semibold hover:text-accent hover:underline" title="Open this part in OrbitParts">
          {r.name}
        </a>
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

type Checked = { seen: number; parts: number; odd: (OddHole & { name: string })[]; unread: string[] };

// Every hole of the picked part, or of all the tab's parts: one after the other, as Onshape takes a few seconds for
// a part with many faces. Read through the member's own Onshape page, so none of the team's yearly calls.
function CheckHoles({ only, ask, onDone }: { only: string | null; ask: ReturnType<typeof useBridge>["ask"]; onDone: (c: Checked) => void }) {
  const [at, setAt] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  async function run() {
    setFailed(false);
    setAt("…");
    try {
      const all = await ask("parts");
      const list = only && all.some((p) => p.partId === only) ? all.filter((p) => p.partId === only) : all;
      const out: Checked = { seen: 0, parts: list.length, odd: [], unread: [] };
      for (const [i, p] of list.entries()) {
        setAt(`${i + 1} of ${list.length}`);
        const body = await ask("body", { partId: p.partId }).catch(() => null);
        if (!body) {
          out.unread.push(p.name);
          continue;
        }
        const r = oddHoles(body);
        out.seen += r.seen;
        out.odd.push(...r.odd.map((h) => ({ ...h, name: p.name })));
      }
      onDone(out);
    } catch {
      setFailed(true);
    }
    setAt(null);
  }
  return (
    <button onClick={run} disabled={at !== null} className="btn h-8 shrink-0 px-2.5 text-xs tabular-nums active:scale-[0.98] disabled:opacity-60" title="Finds holes that are nearly, but not quite, one of the team's sizes">
      {at ? `Checking ${at}` : failed ? "Try the holes again" : only ? "Check its holes" : "Check holes"}
    </button>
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
