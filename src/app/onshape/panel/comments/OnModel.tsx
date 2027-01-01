"use client";

import { useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { CommentContext, CommentRow, useStickyList } from "@/components/review/Comments";
import { initials } from "@/components/ui/Avatar";
import type { ReviewComment } from "@/lib/data/cadReview";
import type { Live } from "@/lib/panel/live";
import { isActive, statusOf } from "@/lib/reviews/status";
import { LinkChips } from "../live/comments/LinkChips";
import type { Spot } from "../live/comments/links";
import { useGo } from "../live/comments/useGo";
import type { Bridge } from "../live/useBridge";

export type Tab = "part" | "system" | "me" | "check" | "all";

// A comment as the model finds it: its place in its part's own frame is known for the open tab's comments.
const spotOf = (c: ReviewComment, live: Live | null): Spot & { id: string } => {
  const here = live?.comments.find((x) => x.id === c.id);
  const anchors = c.anchors ?? (c.anchor ? [c.anchor] : []);
  return { id: c.id, partKey: c.partKey, model: c.model, anchors, pose: c.view?.pose ?? null, world: c.pin, local: here?.local ?? anchors[0]?.sig.c ?? null };
};
const isOn = (c: ReviewComment, keys: ReadonlySet<string>) => (!!c.partKey && keys.has(c.partKey)) || !!c.anchors?.some((a) => keys.has(a.key));

// The comments beside Onshape's model (plan/onshape-extension.md): what they're about, one tap apart, and the arrows go
// through them with the camera following. `children`: the page's whole list, by system, as it always was.
export function OnModel({
  b,
  live,
  comments,
  mySystem,
  current,
  onCurrent,
  children,
}: {
  b: Bridge;
  live: Live | null;
  comments: ReviewComment[];
  mySystem: { id: string; mine: boolean } | null; // `mine`: the member's own; else the one this page is on
  current: string | null;
  onCurrent: (id: string) => void;
  children: React.ReactNode;
}) {
  const ctx = useContext(CommentContext)!;
  const [picked, setPicked] = useState<Tab | null>(null);
  const keys = new Set(b.items.flatMap((p) => (p.key ? [p.key] : [])));
  const of: Record<Exclude<Tab, "all">, (c: ReviewComment) => boolean> = {
    part: (c) => c.state !== "done" && isOn(c, keys),
    system: (c) => isActive(c.state) && c.systemId === mySystem?.id,
    me: (c) => isActive(c.state) && c.assignedTo?.id === ctx.me.id,
    check: (c) => c.state === "to_check",
  };
  // What's picked, when it has comments; what the member chose from then on.
  const tab: Tab = picked ?? (comments.some(of.part) ? "part" : "all");
  const keep = tab === "all" ? () => false : of[tab];
  // One whose status moves it stays, struck through, until another tab or part is picked.
  const list = useStickyList(comments, keep, tab === "part" ? `part ${[...keys].sort().join()}` : tab);

  const now = comments.find((c) => c.id === current) ?? null;
  const { links, error, press, again } = useGo(b, live, now && spotOf(now, live));
  const go = (id: string) => {
    setPicked(tab); // going to one picks its part, which mustn't change the list
    if (id === current) again();
    else onCurrent(id);
  };

  const step = useEffectEvent((by: 1 | -1) => {
    if (!list.length) return;
    const i = list.findIndex(({ c }) => c.id === current);
    go(list[i < 0 ? (by > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, i + by))].c.id);
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.altKey || e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, dialog, [role=menu]")) return;
      e.preventDefault();
      step(e.key === "ArrowDown" ? 1 : -1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const rows = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (current) rows.current?.querySelector(`[data-comment="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  // The strip pins the tab's open comments already; this page adds the one it shows when it isn't among them.
  const { tell, shown } = b;
  const extra = now && live && !live.comments.some((c) => c.id === now.id) ? now : null;
  const pin = extra && JSON.stringify([{ id: extra.id, key: extra.partKey, world: extra.pin, local: spotOf(extra, live).local, text: initials(extra.author ?? "?"), color: statusOf(extra.state).color }]);
  useEffect(() => {
    tell({ type: "pins", pins: pin ? JSON.parse(pin) : [] });
  }, [pin, shown, tell]);
  useEffect(() => () => tell({ type: "pins", pins: [] }), [tell]);

  const tabs: { key: Tab; label: string; n: number | null }[] = [
    { key: "part", label: "This part", n: comments.filter(of.part).length },
    ...(mySystem ? [{ key: "system" as const, label: mySystem.mine ? "My system" : "This system", n: comments.filter(of.system).length }] : []),
    { key: "me", label: "For me", n: comments.filter(of.me).length },
    { key: "check", label: "To check", n: comments.filter(of.check).length },
    { key: "all", label: "All", n: null },
  ];
  const nothing = { part: keys.size ? "No comments on this part." : "Pick a part on the model.", system: "Nothing open here.", me: "Nothing is waiting for you.", check: "Nothing to check.", all: "" };
  const where = now && (
    <div className="mx-2 mt-2 mb-2 space-y-1.5">
      <LinkChips c={spotOf(now, live)} links={links} onPress={press} />
      {error && <p className="text-xs text-warn">Couldn&apos;t show it on the model: {error}</p>}
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Comments">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setPicked(t.key)} className={`press h-8 rounded-full border px-2.5 text-xs font-semibold active:scale-[0.98] ${tab === t.key ? "border-accent bg-accent text-white" : "border-line text-fg-2 hover:border-accent/60"}`}>
            <span>{t.label}</span>
            {!!t.n && <span className="ms-1 tabular-nums opacity-80">{t.n}</span>}
          </button>
        ))}
      </div>
      {tab === "all" ? (
        <>
          {where}
          {children}
        </>
      ) : list.length ? (
        // A press on one's words goes to it on the model; "Answer" opens it.
        <CommentContext.Provider value={{ ...ctx, open: (c) => go(c.id) }}>
          <div ref={rows} className="space-y-1.5">
            {list.map(({ c, gone }) => (
              <div key={c.id} data-comment={c.id} aria-current={c.id === current || undefined} className={`rounded-lg ${c.id === current ? "ring-2 ring-accent" : ""}`}>
                <ul>
                  <CommentRow c={c} gone={gone} where={tab !== "system"} />
                </ul>
                {c.id === current && (
                  <>
                    {where}
                    <button type="button" onClick={() => ctx.open?.(c)} className="btn mx-2 mb-2 h-8 px-3 text-xs active:scale-[0.98]">
                      Answer
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
          {list.length > 1 && <p className="text-xs text-muted">↑ ↓ go through them on the model.</p>}
        </CommentContext.Provider>
      ) : (
        <p className="text-xs text-muted">{nothing[tab]}</p>
      )}
    </div>
  );
}
