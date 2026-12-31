"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CLOSE_PART_WINDOWS_EVENT, openPartWindow, topPartWindow } from "@/components/bom/PartDetailsHost";
import { applyView, decodeView } from "@/components/viewer/viewState";
import { Avatar } from "@/components/ui/Avatar";
import { FOLLOWED_BEAT_MS } from "@/lib/presence/beats";
import { currentScene } from "./followBus";
import { FOLLOW_EVENT, following, setFollowing, type Following } from "./follow";

type At = { tab: string; name: string; path: string; part: string | null; view: string | null; seq: number; hidden: boolean; at: number };

// The owner following a member (Harel, 2026-12-31): this browser goes where they go: their page
// (with its filters), the part window they have on top and the 3D view on CAD and Assembly pages.
// Only what they move is followed, so the owner can still look around between their moves. The bar
// says whom, and Stop. Only mounted for the owner (the layout checks OWNER_EMAIL).
export function FollowBar() {
  const router = useRouter();
  const [who, setWho] = useState<Following | null>(null);
  const [state, setState] = useState<{ path: string; hidden: boolean } | "gone" | null>(null);
  const last = useRef<{ path?: string; part?: string | null; view?: string | null }>({});

  useEffect(() => {
    const read = () => {
      setWho(following());
      last.current = {};
      setState(null);
    };
    read();
    window.addEventListener(FOLLOW_EVENT, read);
    return () => window.removeEventListener(FOLLOW_EVENT, read);
  }, []);

  useEffect(() => {
    if (!who) return;
    let live = true;
    let timer = 0;
    let goneSince = 0;
    const ask = async () => {
      const r = await fetch(`/api/activity/follow?tab=${encodeURIComponent(who.tab)}`, { cache: "no-store" }).catch(() => null);
      const d = r?.ok ? ((await r.json().catch(() => null)) as { at: At | null } | null) : null;
      if (!live) return;
      const at = d?.at ?? null;
      if (d && !at) {
        setState("gone");
        goneSince ||= Date.now();
        if (Date.now() - goneSince > 6000) return setFollowing(null);
      } else if (at) {
        goneSince = 0;
        setState({ path: at.path, hidden: at.hidden });
        const seen = last.current;
        if (at.path !== seen.path) {
          seen.path = at.path;
          if (location.pathname + location.search !== at.path) router.push(at.path, { scroll: false });
        }
        if (at.part !== seen.part) {
          const before = seen.part;
          seen.part = at.part;
          if (at.part) {
            if (topPartWindow() !== at.part) void openPartWindow(at.part);
          } else if (before) window.dispatchEvent(new Event(CLOSE_PART_WINDOWS_EVENT));
        }
        if (at.view && at.view !== seen.view) {
          const scene = currentScene();
          const v = decodeView(at.view);
          if (scene && v) {
            seen.view = at.view;
            applyView(scene, v, true);
          }
        }
      }
      timer = window.setTimeout(ask, FOLLOWED_BEAT_MS);
    };
    void ask();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [who, router]);

  if (!who) return null;
  return (
    <div role="status" className="fixed top-[calc(var(--topbar-h)+0.5rem)] left-1/2 z-[60] flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-accent bg-surface/95 py-1 pr-1 pl-2 text-sm shadow-lg backdrop-blur-md">
      <Avatar name={who.name} size={22} />
      <span className="min-w-0 truncate">
        {state === "gone" ? (
          <>
            <bdi translate="no">{who.name}</bdi> left the app
          </>
        ) : (
          <>
            Following <bdi translate="no" className="font-semibold">{who.name}</bdi>
            {state && state.hidden && <span className="text-muted"> · in the background</span>}
          </>
        )}
      </span>
      <button type="button" className="btn h-8 shrink-0 rounded-full px-3 text-xs active:scale-[0.98]" onClick={() => setFollowing(null)}>
        Stop
      </button>
    </div>
  );
}
