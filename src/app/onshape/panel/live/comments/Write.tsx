"use client";

import { useEffect, useRef, useState } from "react";
import { ForSelect } from "@/components/review/ForSelect";
import { SnipPicture, uploadSnip } from "@/components/review/Snip";
import type { Picked } from "@/lib/panel/bridge";
import type { Live } from "@/lib/panel/live";
import type { PanelVersion } from "@/lib/reviews/panelVersion";
import { Close } from "../Close";
import type { StripProps } from "../strip";
import { BigSnip } from "./BigSnip";
import { LinkChip } from "./Chip";
import { entityOfPick } from "./links";
import { saveHere, whereOf } from "./save";
import { takeShot, takeSnip, type Shot } from "./shot";
import { useLinks } from "./useLinks";

// A comment from the model (plan/onshape-extension.md): what's picked is linked and a picture of the view goes along by
// itself, so it's pick, Alt+M, type, Enter. A member's old copy of the extension gives the part and the point alone.
export function Write({ b, live, reload, big, picked, onClose }: StripProps & { live: Live; picked: Picked | null; onClose: () => void }) {
  const place = b.place!;
  const me = live.me?.id ?? "";
  const full = b.bridge >= 2;
  const { links, drop, ready } = useLinks(b, live, full);
  const picks = full ? links : picked ? [{ id: "picked", pick: picked, linked: null }] : [];
  const where = whereOf(live, picks);
  const { systemId } = where;
  const [body, setBody] = useState("");
  const [whose, setWhose] = useState<{ id: string; name: string } | null>(null);
  const [shot, setShot] = useState<Shot | null>(null);
  const camera = useRef<unknown>(null); // of the last picture: the comment opens in that view even without it
  const [taking, setTaking] = useState<"view" | "snip" | null>(full ? "view" : null);
  const [drawing, setDrawing] = useState(false);
  const [asking, setAsking] = useState(false); // Esc with words written
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  const version = useRef<Promise<PanelVersion["version"]>>(Promise.resolve(null));
  useEffect(() => {
    version.current = Promise.resolve(null);
    if (!systemId) return;
    const q = new URLSearchParams({ systemId, did: place.did, wv: place.wvm === "v" ? "v" : "w", wvId: place.wvmid });
    version.current = fetch(`/api/panel/version?${q}`)
      .then((r) => (r.ok ? (r.json() as Promise<PanelVersion>) : null))
      .then((v) => v?.version ?? null)
      .catch(() => null);
  }, [systemId, place.did, place.wvm, place.wvmid]);

  // The view as it is now, taken once.
  const { ask } = b;
  useEffect(() => {
    if (!full) return;
    let on = true;
    takeShot({ ask })
      .then((s) => {
        if (!on) return;
        camera.current = s.view;
        setShot(s);
      })
      .catch(() => {}) // a comment without its picture is still one; "Picture" takes another
      .finally(() => on && setTaking(null));
    return () => {
      on = false;
    };
  }, [full, ask]);

  async function take(what: "view" | "snip") {
    setTaking(what);
    setError(null);
    try {
      const s = what === "snip" ? await takeSnip(b) : await takeShot(b);
      if (s) {
        camera.current = s.view;
        setShot(s);
      }
      if (s && what === "snip") setDrawing(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The picture didn't come. Try again.");
    }
    setTaking(null);
    box.current?.focus();
  }

  const leave = () => (body.trim() ? setAsking(true) : onClose());
  async function save() {
    if (busy || !body.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const up = shot ? await uploadSnip(shot) : null;
      if (up && "error" in up) return setError(up.error);
      const r = await saveHere({ b, live, body, picks: full ? await ready() : picks, version: await version.current, snip: up?.snip ?? null, camera: camera.current, assignedTo: whose?.id ?? null });
      if (r.error) return setError(r.error);
      reload();
      b.tell({ type: "again" });
      onClose();
    } catch {
      setError("Couldn't save it. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const unread = links.filter((l) => l.linked === null && entityOfPick(l.pick)).length;
  return (
    <div
      className="space-y-2 border-b border-line p-3"
      onKeyDown={(e) => {
        if (drawing || e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        if (asking) setAsking(false);
        else leave();
      }}
    >
      <div className="flex items-center gap-2 text-xs text-muted">
        <span className="min-w-0 truncate">
          On{" "}
          <b translate={where.name ? "no" : undefined} dir="auto" className="text-fg-2">
            {where.name ?? "the whole robot"}
          </b>
        </span>
        <Close onClose={leave} />
      </div>
      {full && links.length > 0 && (
        <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
          {links.map((l) => {
            const edge = !!entityOfPick(l.pick);
            const other = l.pick.key !== where.key;
            return <LinkChip key={l.id} text={edge ? (l.linked?.text ?? (l.linked === undefined ? "Reading…" : "Only the part")) : ""} part={!edge || other ? l.pick.name : null} onDrop={() => drop(l.id)} />;
          })}
        </div>
      )}
      {drawing && shot && (
        <BigSnip
          big={big}
          title={body.trim() || "Snip"}
          src={shot.dataUrl}
          w={shot.w}
          h={shot.h}
          initial={shot.strokes.map((l) => ({ ...l, by: me }))}
          me={me}
          isAuthor
          onClose={() => setDrawing(false)}
          onConfirm={(lines) => {
            setShot({ ...shot, strokes: lines.map(({ c, s, p }) => ({ c, s, p })) });
            setDrawing(false);
          }}
        />
      )}
      <textarea
        ref={box}
        autoFocus
        dir="auto"
        rows={5}
        maxLength={2000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void save();
          }
        }}
        placeholder="What should change here?"
        className="input w-full resize-none text-base"
      />
      {full && (
        <div className="flex items-start gap-2">
          {shot && (
            // A tall one narrower: all of the box stays on a laptop's screen.
            <span className="relative shrink-0" style={{ width: `min(16rem, ${(11 * shot.w) / shot.h}rem)` }}>
              <button type="button" onClick={() => setDrawing(true)} title="Open it, to draw on it" className="block w-full overflow-hidden rounded-md border border-line hover:border-accent/60">
                <SnipPicture src={shot.dataUrl} w={shot.w} h={shot.h} strokes={shot.strokes} />
              </button>
              <button type="button" onClick={() => setShot(null)} aria-label="Remove the picture" title="Remove the picture" className="absolute -end-1.5 -top-1.5 flex size-6 items-center justify-center rounded-full border border-line bg-surface text-sm leading-none text-muted shadow-sm hover:text-fg">
                ×
              </button>
            </span>
          )}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {shot ? (
              <button type="button" onClick={() => setDrawing(true)} className="btn h-9 px-3 text-sm active:scale-[0.98]">
                Draw
              </button>
            ) : (
              <button type="button" onClick={() => take("view")} disabled={!!taking} className="btn h-9 px-3 text-sm active:scale-[0.98] disabled:opacity-60">
                {taking === "view" ? "Taking a picture…" : "Picture"}
              </button>
            )}
            <button type="button" onClick={() => take("snip")} disabled={!!taking} className="btn h-9 px-3 text-sm active:scale-[0.98] disabled:opacity-60" title="Drag a rectangle on the model">
              {taking === "snip" ? "Drag on the model…" : "Snip"}
            </button>
            <ForSelect value={whose} onChange={setWhose} className="h-9" />
          </div>
        </div>
      )}
      {unread > 0 && <p className="text-xs text-warn">{unread === 1 ? "One pick couldn't be read, so only its part is linked." : `${unread} picks couldn't be read, so only their part is linked.`}</p>}
      {error && <p className="text-xs text-bad">{error}</p>}
      {asking ? (
        <div className="flex items-center gap-2 text-xs">
          <span className="min-w-0 flex-1">Drop what you wrote?</span>
          <button type="button" onClick={() => setAsking(false)} className="btn h-8 px-2.5 text-xs active:scale-[0.98]">
            Keep writing
          </button>
          <button type="button" onClick={onClose} className="btn-danger h-8 px-2.5 text-xs active:scale-[0.98]">
            Drop it
          </button>
        </div>
      ) : (
        <button onClick={save} disabled={busy || !body.trim()} className="btn-primary h-9 w-full justify-center text-sm active:scale-[0.98] disabled:opacity-60" title="Enter. Shift+Enter starts a new line">
          {busy ? "Saving…" : "Comment"}
        </button>
      )}
    </div>
  );
}
