"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { initials } from "@/components/ui/Avatar";
import type { Picked, PinMark, Place } from "@/lib/panel/bridge";
import { diameterIn, holeNote, oddHoles, type OddHole } from "@/lib/panel/holes";
import { rowsFor, viewAt, type Live, type LiveComment, type LiveRow } from "@/lib/panel/live";
import type { PanelVersion } from "@/lib/reviews/panelVersion";
import { statusOf } from "@/lib/reviews/status";
import { commentHere } from "./actions";
import { useBridge } from "./useBridge";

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

const round = (n: number) => String(Math.round(n * 1000) / 1000);
const BUSY: Record<NonNullable<LiveRow["busy"]>["kind"], (b: NonNullable<LiveRow["busy"]>) => string> = {
  making: (b) => `In ${b.where} now${b.n ? `, ${b.n} made` : ""}. A change here means making it again.`,
  made: (b) => `${b.n} already made. A change here means making it again.`,
  ordered: (b) => `${b.n} on order.`,
};

export function LiveStrip() {
  const { place, items, measure, pin, again, tell, ask } = useBridge();
  const { answer, reload } = useLive(place, again);
  const live = answer?.live ?? null;
  const [writing, setWriting] = useState<Picked | null>(null);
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
  const one = items.length === 1 && items[0].kind !== "other" ? items[0] : null;
  const pickedNow = one ? `${one.key} ${one.world?.join()}` : "";
  const [seenPick, setSeenPick] = useState(pickedNow);
  if (pickedNow !== seenPick) {
    setSeenPick(pickedNow);
    if (pickedNow) {
      setOpenComment(null);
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

  return (
    <div ref={box} className="w-85 bg-surface text-sm text-fg" data-onshape-panel>
      {writing && live?.robot ? (
        <Write picked={writing} live={live} place={place} onClose={() => setWriting(null)} onSaved={reload} />
      ) : comment ? (
        <Comment c={comment} onAll={allComments} onClose={() => setOpenComment(null)} />
      ) : holes && (listing || !one) ? (
        <Holes checked={holes} onClose={() => setHoles(null)} />
      ) : one && (rows.length > 0 || d !== null || live?.robot) ? (
        <div className="space-y-2 border-b border-line p-3">
          {rows.length > 0 ? <PartLines rows={rows} /> : live?.robot && one.key && <p className="text-muted">Not in {live.robot.label ?? live.robot.name}&apos;s BOM.</p>}
          {d !== null && <HoleLine d={d} />}
          {live?.robot && one.key && <PartComments list={live.comments.filter((c) => c.partKey === one.key)} onOpen={setOpenComment} onWrite={() => setWriting(one)} />}
        </div>
      ) : null}
      <div className="flex min-h-10 items-center gap-2 px-3 py-1.5">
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

function PartComments({ list, onOpen, onWrite }: { list: LiveComment[]; onOpen: (id: string) => void; onWrite: () => void }) {
  return (
    <div className="space-y-1">
      {list.slice(0, 3).map((c) => (
        <button key={c.id} onClick={() => onOpen(c.id)} className="flex w-full items-center gap-1.5 rounded-md bg-raised px-2 py-1 text-start text-xs hover:bg-line">
          <span className="size-2 shrink-0 rounded-full" style={{ background: c.color }} />
          <span className="truncate" translate="no" dir="auto">
            {c.body}
          </span>
        </button>
      ))}
      <button onClick={onWrite} className="btn h-8 w-full text-xs active:scale-[0.98]">
        Comment here
      </button>
    </div>
  );
}

function Comment({ c, onAll, onClose }: { c: LiveComment; onAll: () => void; onClose: () => void }) {
  return (
    <div className="space-y-2 border-b border-line p-3">
      <div className="flex items-center gap-2 text-xs text-muted">
        <b translate="no" className="text-fg-2">
          {c.author ?? "Someone"}
        </b>
        <Badge size="xs">{statusOf(c.state).label}</Badge>
        {c.systemName && (
          <span translate="no" className="truncate">
            {c.systemName}
          </span>
        )}
        <Close onClose={onClose} />
      </div>
      <p translate="no" dir="auto" className="max-h-40 overflow-y-auto break-words whitespace-pre-wrap">
        {c.body}
      </p>
      <button onClick={onAll} className="btn h-8 w-full text-xs active:scale-[0.98]">
        {c.replies ? `${c.replies} ${c.replies === 1 ? "reply" : "replies"} · answer or change its status` : "Answer or change its status"}
      </button>
    </div>
  );
}

const Close = ({ onClose }: { onClose: () => void }) => (
  <button onClick={onClose} aria-label="Close" title="Close" className="ms-auto size-7 shrink-0 rounded-md text-base leading-none text-muted hover:bg-raised">
    ×
  </button>
);

// The comment goes on the part and the point picked when "Comment here" was pressed, on the Onshape version the
// panel's own comment page would use.
function Write({ picked, live, place, onClose, onSaved }: { picked: Picked; live: Live; place: Place; onClose: () => void; onSaved: () => void }) {
  const row = picked.key ? rowsFor(live, picked.key, picked.name)[0] : undefined;
  const systemId = live.link ? live.link.systemId : (row?.systemId ?? null);
  const partName = row?.name ?? picked.name;
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const version = useRef<Promise<PanelVersion["version"]>>(Promise.resolve(null));
  useEffect(() => {
    if (!systemId) return;
    const q = new URLSearchParams({ systemId, did: place.did, wv: place.wvm === "v" ? "v" : "w", wvId: place.wvmid });
    version.current = fetch(`/api/panel/version?${q}`)
      .then((r) => (r.ok ? (r.json() as Promise<PanelVersion>) : null))
      .then((v) => v?.version ?? null)
      .catch(() => null);
  }, [systemId, place.did, place.wvm, place.wvmid]);

  async function save() {
    if (busy || !body.trim()) return;
    setBusy(true);
    setError(null);
    const final = live.link; // its tab's points are the 3D view's own
    const r = await version.current
      .then((v) =>
        commentHere({
          robotId: live.robot!.id,
          systemId,
          model: live.link?.model ?? "final",
          body,
          part: picked.key ? { key: picked.key, name: partName } : null,
          version: v,
          world: final && place.kind === "assembly" ? picked.world : null,
          local: picked.local,
          view: final && place.kind === "assembly" && picked.world ? viewAt(picked.view, picked.world) : null,
        }),
      )
      .catch(() => ({ error: "Couldn't save it. Check the connection and try again." }));
    setBusy(false);
    if (r.error) return setError(r.error);
    onSaved();
    onClose();
  }

  return (
    <div className="space-y-2 border-b border-line p-3">
      <div className="flex items-center gap-2 text-xs text-muted">
        <span className="min-w-0 truncate">
          On{" "}
          <b translate="no" className="text-fg-2">
            {partName ?? "the model"}
          </b>
        </span>
        <Close onClose={onClose} />
      </div>
      <textarea
        autoFocus
        dir="auto"
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void save();
          }
        }}
        placeholder="What should change here?"
        className="input w-full resize-none"
      />
      {error && <p className="text-xs text-bad">{error}</p>}
      <button onClick={save} disabled={busy || !body.trim()} className="btn-primary h-9 w-full text-sm active:scale-[0.98] disabled:opacity-60">
        {busy ? "Saving…" : "Comment"}
      </button>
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
        const body = await ask("body", p.partId).catch(() => null);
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
