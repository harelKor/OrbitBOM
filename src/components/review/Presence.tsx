"use client";

import { useEffect, useRef, useState } from "react";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import type { ModelKind } from "@/components/dashboard/ModelToggle";
import { applyView, captureView, decodeView, encodeToFollow } from "@/components/viewer/viewState";
import { following as ownerFollowing } from "@/components/shell/follow";
import { Avatar } from "@/components/ui/Avatar";

// Who else is on this CAD page, and Follow (Wave 4, Harel 2026-12-31): their pictures in the 3D view's
// corner; while someone presents a Design Review the others can follow their camera. The page asks a
// small route every 5 s (every 1.5 s while following); nothing is kept in the database.
type Other = { id: string; name: string; avatar: string | null; presenting: boolean };
type Lead = { id: string; name: string; view?: string; kind: string; seq: number };

const EVERY_MS = 5000;
const FOLLOW_MS = 1500;
const SEND_MS = 600; // the presenter's view, at most this often

// This page, told apart from the member's other devices and tabs. Not kept in sessionStorage: a
// duplicated tab copies that.
const TAB = (Math.random().toString(36) + Math.random().toString(36)).replace(/[^a-z0-9]/g, "");

export function Presence({ robotId, tools, kind, presenting }: { robotId: string; tools: SceneTools | null; kind: ModelKind; presenting: boolean }) {
  const [others, setOthers] = useState<Other[]>([]);
  const [lead, setLead] = useState<Lead | null>(null);
  const [following, setFollowing] = useState(false);
  const applied = useRef(0);
  const latest = useRef<Lead | null>(null); // `lead`, for the next ask
  const sent = useRef(""); // the presenter's view the server has

  // Being here, and seeing who else is.
  useEffect(() => {
    let gone = false;
    let asking = false;
    const ask = async () => {
      if (asking || document.visibilityState !== "visible") return;
      asking = true;
      // The owner following someone here isn't shown among those on the page (Harel, 2026-12-31).
      const quiet = !presenting && !!ownerFollowing();
      const had = latest.current;
      const query = new URLSearchParams({ t: TAB, have: following ? String(had?.view ? had.seq : 0) : "-", ...(presenting ? { p: "1" } : quiet ? { quiet: "1" } : {}) });
      const r = await fetch(`/api/robots/${robotId}/presence?${query}`, { cache: "no-store" }).catch(() => null);
      const d = r?.ok ? ((await r.json().catch(() => null)) as { others: Other[]; lead: Lead | null; led?: boolean } | null) : null;
      asking = false;
      if (gone || !d) return;
      setOthers(d.others);
      // The server leaves out a view this page has: it's the one from before.
      const lead = d.lead && { ...d.lead, view: d.lead.view ?? (had?.seq === d.lead.seq ? had.view : undefined) };
      latest.current = lead;
      setLead(lead);
      // Nobody's view is there to follow (this page was away for a while, the server started again):
      // the presenter's goes out again, though the camera didn't move.
      if (presenting && d.led === false) sent.current = "";
    };
    void ask();
    const timer = setInterval(ask, following ? FOLLOW_MS : EVERY_MS);
    document.addEventListener("visibilitychange", ask);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [robotId, presenting, following]);

  // Presenting: the view goes out when it changes (the camera, or what's hidden, every 2 s at most).
  // It counts as sent once the server took it, so one lost on the way goes out again.
  useEffect(() => {
    if (!presenting || !tools) return;
    sent.current = "";
    let timer = 0;
    let sending = false;
    let gone = false;
    const send = () => {
      clearTimeout(timer);
      timer = window.setTimeout(async () => {
        if (sending) return; // the next turn sends what changed meanwhile
        const view = encodeToFollow(captureView(tools));
        if (view === sent.current) return;
        sending = true;
        const r = await fetch(`/api/robots/${robotId}/presence`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ view, kind, tab: TAB }) }).catch(() => null);
        sending = false;
        if (r?.ok && !gone) sent.current = view;
      }, SEND_MS);
    };
    send();
    const unWatch = tools.watch(send);
    const again = setInterval(send, 2000);
    return () => {
      gone = true;
      clearTimeout(timer);
      clearInterval(again);
      unWatch();
    };
  }, [presenting, tools, robotId, kind]);

  // Following: each new view of the presenter's, once. They left, or are on the other model: it stops.
  const canFollow = !!lead && lead.kind === kind && !presenting;
  const followNow = following && canFollow;
  useEffect(() => {
    if (!followNow || !tools || !lead?.view || applied.current === lead.seq) return;
    const v = decodeView(lead.view);
    applied.current = lead.seq;
    if (v) applyView(tools, v, true);
  }, [followNow, tools, lead]);

  if (!others.length) return null;
  const shown = others.slice(0, 4);
  return (
    <div className="pointer-events-auto absolute right-3 bottom-4 z-10 flex items-center gap-2 lg:top-3 lg:right-[8.75rem] lg:bottom-auto">
      {canFollow && (
        <button
          type="button"
          onClick={() => {
            applied.current = 0;
            setFollowing(!following);
          }}
          aria-pressed={followNow}
          className={`press flex h-9 items-center rounded-full border px-3 text-xs font-semibold shadow-sm backdrop-blur active:scale-[0.98] ${followNow ? "border-accent bg-accent text-white" : "border-line bg-surface/95 text-fg"}`}
        >
          {followNow ? "Stop following" : `Follow ${firstName(lead!.name)}`}
        </button>
      )}
      <div translate="no" className="flex -space-x-2" title={others.map((o) => (o.presenting ? `${o.name} (presenting)` : o.name)).join(", ")}>
        {shown.map((o) => (
          <Face key={o.id} o={o} />
        ))}
        {others.length > shown.length && <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-surface bg-raised text-[0.6875rem] font-bold text-fg-2 tabular-nums">{`+${others.length - shown.length}`}</span>}
      </div>
    </div>
  );
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

// The member's face, ringed while they present.
function Face({ o }: { o: Other }) {
  return (
    <span className={`flex rounded-full border-2 shadow-sm ${o.presenting ? "border-accent ring-2 ring-accent/50" : "border-surface"}`}>
      <Avatar name={o.name} src={o.avatar} size={28} />
    </span>
  );
}
