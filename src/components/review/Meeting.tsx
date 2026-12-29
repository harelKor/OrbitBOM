"use client";

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { setReviewCommentStatus } from "@/app/(app)/review-comments-actions";
import type { ModelKind } from "@/components/dashboard/ModelToggle";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import { applyView, type ViewState } from "@/components/viewer/viewState";
import { Icon } from "@/components/ui/Icon";
import { useBackCloses } from "@/components/ui/useBackCloses";
import { useEscape } from "@/components/ui/useEscape";
import type { ReviewComment } from "@/lib/data/cadReview";
import type { DesignReview } from "@/lib/reviews/designReviews";
import { goTo, meetingButtons, meetingList, newIn, placeIn, tally, toggleDone, type MeetingAt, type MeetingButton } from "@/lib/reviews/meeting";
import { statusOf } from "@/lib/reviews/status";
import { leaveFullScreen, useBigScreen } from "./bigScreen";
import { CommentContext, CommentRow, useCommentAction } from "./Comments";
import { FinishWindow } from "./DesignReviews";
import { useOthersComments } from "./useOthersComments";

// Present (Harel, 2026-12-29): a Design Review on the big screen. The CAD page's 3D view takes the screen,
// with one comment beside it at a time; ← → go through them. It's the same page with the rest left out,
// so the 3D model isn't loaded again. The rules are in lib/reviews/meeting.ts.

// The page before it, to go back to. Kept by the page (CadReview), as a comment on the other model
// (Basepart | Final) opens a screen of its own.
export type Meeting = { at: MeetingAt; from: { kind: ModelKind; view: ViewState | null; focus: string | null; side: boolean | null } };
// `drafts`: replies being written, by comment.
export type MeetingStore = { now: Meeting | null; set: React.Dispatch<React.SetStateAction<Meeting | null>>; drafts: Map<string, string> };
export function useMeetingStore(): MeetingStore {
  const [now, set] = useState<Meeting | null>(null);
  const [drafts] = useState(() => new Map<string, string>());
  // A link pressed while presenting: full screen goes with the page.
  useEffect(() => leaveFullScreen, []);
  return useMemo(() => ({ now, set, drafts }), [now, drafts]);
}

export function useMeeting({
  robotId,
  store,
  reviews,
  word,
  comments,
  tools,
  kind,
  busy,
  root,
  show,
  onLeave,
}: {
  robotId: string;
  store: MeetingStore | undefined;
  reviews: DesignReview[] | undefined;
  word?: string;
  comments: ReviewComment[];
  tools: SceneTools | null;
  kind: ModelKind;
  busy: boolean; // a comment or a snip is being made: the comment on screen stays
  root: React.RefObject<HTMLElement | null>;
  show: (c: ReviewComment | null) => void; // the 3D view goes to it; null (past the last one): all of it
  onLeave: (from: Meeting["from"]) => void; // the page as it was
}) {
  const now = store?.now ?? null;
  const at = now?.at ?? null;
  const dr = at ? (reviews?.find((d) => d.id === at.reviewId) ?? null) : null;
  const on = !!dr;
  const list = useMemo(() => (at ? meetingList(comments, at.reviewId, at.hidden) : []), [at, comments]);
  const place = at ? placeIn(list, at) : 0;
  const current = on ? (list[place] ?? null) : null;
  const set = store?.set;

  const go = (to: (place: number, list: ReviewComment[]) => number) => {
    if (!busy) set?.((m) => m && { ...m, at: goTo(m.at, list, to(placeIn(list, m.at), list)) });
  };
  const leave = () => {
    if (!now) return;
    leaveFullScreen();
    set?.(null);
    onLeave(now.from);
  };
  // An author's view hides and cuts as they had it: the next comment is shown in the page's own again.
  const authors = useRef(false);
  const base = now?.from.kind === kind ? now.from.view : null;
  const showNow = async (c: ReviewComment | null, still: () => boolean) => {
    if (!tools) return;
    tools.measure(null);
    tools.measure("any");
    if (authors.current) {
      const { vis, section, mates, edges } = base ?? {};
      applyView(tools, { vis, section, mates, edges, pose: tools.pose() }, false);
      await tools.whenLoaded();
      if (!still()) return; // already on the next one
    }
    authors.current = !!c && !c.partKey;
    show(c);
  };
  const latest = useRef({ showNow, go, leave, busy });
  useEffect(() => {
    latest.current = { showNow, go, leave, busy };
  });

  useOthersComments(robotId, on, word);
  // Out of full screen by the browser's own Esc: out of Present too, unless something is being written.
  const exited = useCallback(() => {
    const writing = [...document.querySelectorAll<HTMLTextAreaElement>("[data-meeting] textarea")].some((t) => t.value.trim());
    if (!latest.current.busy && !writing && !document.querySelector("dialog[open]")) latest.current.leave();
  }, []);
  useBigScreen(on, exited);
  useEscape(on && !busy, leave);
  useBackCloses(on, leave);

  // The 3D view goes to a comment once, when it comes on screen: a refresh with others' comments, or its
  // new status, doesn't take back where the presenter turned it since.
  const shown = useRef<{ id: string | null; tools: SceneTools } | null>(null);
  useEffect(() => {
    if (!on) shown.current = null;
    // Nothing to move from yet: a review with no comments leaves the view as it is.
    if (!on || !tools || (!current && !shown.current)) return;
    const id = current?.id ?? null;
    if (shown.current?.id === id && shown.current.tools === tools) return;
    const mine = (shown.current = { id, tools });
    void tools.whenLoaded().then(() => {
      const still = () => shown.current === mine;
      if (still()) void latest.current.showNow(current, still);
    });
  }, [on, tools, current]);

  // ← → from anywhere on the page, and Page Up / Page Down, which presenters' remotes send. Before the 3D
  // view's own arrows (Shift+arrows still turn it).
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input, textarea, select, [contenteditable=true]")) {
        if (e.key === "Escape" && !t.closest("dialog")) t.blur(); // the next one leaves
        return;
      }
      if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]:not([data-floating])")) return;
      const by = e.key === "ArrowRight" || e.key === "PageDown" ? 1 : e.key === "ArrowLeft" || e.key === "PageUp" ? -1 : 0;
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current.go((p) => p + by);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [on]);

  // The app's menus are under it: Tab and a screen reader don't go there.
  useEffect(() => {
    if (!on) return;
    const off: Element[] = [];
    for (let el: Element | null = root.current; el?.parentElement; el = el.parentElement)
      for (const s of el.parentElement.children)
        if (s !== el && s.matches("aside, header, nav") && !s.hasAttribute("inert")) {
          s.setAttribute("inert", "");
          off.push(s);
        }
    return () => off.forEach((s) => s.removeAttribute("inert"));
  }, [on, root]);

  return {
    dr,
    list,
    place,
    current,
    busy,
    fresh: at ? newIn(list, at.known) : [],
    all: at ? meetingList(comments, at.reviewId, null) : [],
    hidingDone: !!at?.hidden,
    toggleDone: () => set?.((m) => m && { ...m, at: toggleDone(m.at, comments) }),
    go,
    leave,
    sawAuthors: () => void (authors.current = true),
  };
}

export function PresentButton({ dr, onPress }: { dr: DesignReview; onPress: () => void }) {
  return (
    <button type="button" onClick={onPress} className="btn-primary h-9 shrink-0 gap-1.5 px-3 text-sm active:scale-[0.98]" title={`Go through ${dr.name}'s comments on the big screen`}>
      <Icon name="resume" className="h-3.5 w-3.5" />
      Present
    </button>
  );
}

// The comment beside the 3D view: a column on a wide screen, the lower half of a phone held upright.
export function MeetingCard({ meet, robotId, nextVersion, onView }: { meet: ReturnType<typeof useMeeting>; robotId: string; nextVersion: number; onView: (c: ReviewComment) => void }) {
  const ctx = useContext(CommentContext);
  const [finishing, setFinishing] = useState(false);
  const { dr, list, place, current: c } = meet;
  const fresh = meet.fresh.filter((x) => x.authorId !== ctx?.me.id); // they know their own
  if (!dr) return null;
  const canFinish = dr.open && !!ctx?.me.isAdmin;
  const anyDone = meet.hidingDone || list.some((x) => x.state === "done");
  return (
    <div
      data-meeting=""
      role="region"
      aria-label={dr.name}
      // On a phone the comment being written needs the room.
      className={`relative z-10 flex h-[54dvh] w-full shrink-0 flex-col border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-16px_rgb(0_0_0/0.5)] sm:landscape:h-full sm:landscape:w-[clamp(20rem,34vw,36rem)] sm:landscape:border-t-0 sm:landscape:border-l ${meet.busy ? "max-lg:hidden" : ""}`}
    >
      <div className="flex shrink-0 items-center gap-3 px-4 pt-2 pb-1.5 lg:px-6 lg:pt-4 lg:pb-3">
        <span translate="no" className="shrink-0 rounded-full bg-accent/15 px-2.5 py-1 text-xs font-bold text-accent-hover lg:text-sm">
          {dr.name}
        </span>
        {c && <span className="shrink-0 text-lg font-bold whitespace-nowrap text-fg tabular-nums lg:text-2xl">{`${place + 1} of ${list.length}`}</span>}
        {fresh.length > 0 && (
          <button type="button" onClick={() => meet.go((_, l) => l.findIndex((x) => x.id === fresh[0].id))} disabled={meet.busy} className="press min-h-9 shrink-0 animate-pop rounded-full bg-amber-500/15 px-3 text-sm font-semibold whitespace-nowrap text-amber-700 tabular-nums hover:bg-amber-500/25 active:scale-[0.98] dark:text-amber-300" title="Written since you started: show it">
            {`${fresh.length} new`}
          </button>
        )}
        <span className="flex-1" />
        {canFinish && c && (
          <button type="button" onClick={() => setFinishing(true)} className="btn h-9 shrink-0 px-3 text-sm active:scale-[0.98] max-sm:hidden">
            Finish DR
          </button>
        )}
        <button type="button" onClick={meet.leave} aria-label="Leave" title="Leave (Esc)" className="press -mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-fg active:scale-[0.98]">
          <Icon name="close" className="h-5 w-5" />
        </button>
      </div>
      {/* Where the meeting is, each comment in its status's colour. */}
      <div className="flex h-2 shrink-0 items-center gap-0.5 px-4 lg:px-6" aria-hidden>
        {list.map((x, i) => (
          <span key={x.id} className={`min-w-0 flex-1 rounded-full transition-[height,opacity] duration-150 ${i === place ? "h-2" : "h-1 opacity-45"}`} style={{ background: statusOf(x.state).color }} />
        ))}
      </div>

      {c ? (
        <>
          <div key={c.id} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 lg:px-6 lg:py-5">
            <div className="mb-3 flex min-h-9 items-center gap-2 lg:mb-4">
              <h2 translate={c.systemId ? "no" : undefined} className="min-w-0 flex-1 truncate text-base font-bold text-fg lg:text-xl">
                {c.systemId ? (c.systemName ?? "System") : "Whole robot"}
              </h2>
              {anyDone && (
                <button
                  type="button"
                  aria-pressed={meet.hidingDone}
                  onClick={meet.toggleDone}
                  disabled={meet.busy}
                  className={`press min-h-9 shrink-0 rounded-full border px-3 text-xs font-semibold active:scale-[0.98] ${meet.hidingDone ? "border-accent bg-accent/15 text-accent-hover" : "border-line text-fg-2 hover:bg-raised"}`}
                >
                  Hide done
                </button>
              )}
            </div>
            <ul>
              <CommentRow c={c} full big onView={(x) => {
                meet.sawAuthors();
                onView(x);
              }} />
            </ul>
          </div>
          <Steps key={`${c.id}:steps`} c={c} meet={meet} />
        </>
      ) : (
        <End meet={meet} onFinish={canFinish ? () => setFinishing(true) : null} />
      )}
      {finishing && <FinishWindow robotId={robotId} dr={dr} nextVersion={nextVersion} onClose={() => setFinishing(false)} onDone={() => meet.go((_, l) => l.length)} />}
    </div>
  );
}

const LOOK: Record<MeetingButton["kind"], { label: string; className: string }> = {
  on_it: { label: "On it", className: "border-blue-500/60 text-blue-600 hover:bg-blue-500/10 dark:text-blue-400" },
  done: { label: "✓ Done", className: "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-500" },
  send_back: { label: "Send back", className: "border-rose-500/60 text-rose-600 hover:bg-rose-500/10 dark:text-rose-400" },
};

// What the member can press about this comment, and Previous / Next. Once they pressed, Next is the
// button that stands out, with the focus on it.
function Steps({ c, meet }: { c: ReviewComment; meet: ReturnType<typeof useMeeting> }) {
  const ctx = useContext(CommentContext);
  const { pending, error, run } = useCommentAction();
  const [why, setWhy] = useState<string | null>(null); // Send back's note, while it's written
  const [acted, setActed] = useState(false);
  const next = useRef<HTMLButtonElement>(null);
  const buttons = meetingButtons(c, { team: !!ctx?.canTick, approver: !!ctx?.canApprove, author: !!ctx && c.authorId === ctx.me.id }, !!ctx?.me.isMentor);
  const back = buttons.find((b) => b.kind === "send_back");
  const press = (b: MeetingButton, note = "") =>
    run(
      () => setReviewCommentStatus(c.id, b.to, note),
      () => {
        setWhy(null);
        setActed(true);
        next.current?.focus({ preventScroll: true });
      },
    );
  const last = meet.place === meet.list.length - 1;
  const big = "press inline-flex min-w-0 flex-1 items-center justify-center gap-2 rounded-lg border font-semibold whitespace-nowrap active:scale-[0.98] disabled:opacity-50 h-11 px-3 text-base lg:h-13 lg:text-lg";
  return (
    <div className="shrink-0 space-y-2 border-t border-line px-4 py-2.5 lg:space-y-3 lg:px-6 lg:py-4">
      {error && <p className="text-sm text-rose-600">{error}</p>}
      {back && why !== null ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            press(back, why);
          }}
        >
          <textarea dir="auto" autoFocus required={back.note === "must"} value={why} onChange={(e) => setWhy(e.target.value)} rows={2} maxLength={2000} placeholder="Why isn't it done yet?" className="input w-full resize-none text-base" />
          <div className="flex gap-2">
            <button type="button" className={`${big} border-line text-fg-2 hover:bg-raised`} onClick={() => setWhy(null)} disabled={pending}>
              Cancel
            </button>
            <button className={`${big} border-rose-600 bg-rose-600 text-white hover:bg-rose-500`} disabled={pending || (back.note === "must" && !why.trim())}>
              Send back
            </button>
          </div>
        </form>
      ) : (
        buttons.length > 0 && (
          <div className="flex gap-2">
            {buttons.map((b) => (
              <button
                key={b.kind}
                type="button"
                disabled={pending}
                onClick={() => (b.kind === "send_back" ? setWhy("") : press(b))}
                className={`${big} ${LOOK[b.kind].className}`}
                title={b.kind === "on_it" ? "Take it: On it" : b.kind === "send_back" ? "It isn't done yet" : b.to === "done" ? "Approve: Done" : "It's done: goes to To check, for a mentor"}
              >
                {LOOK[b.kind].label}
              </button>
            ))}
          </div>
        )
      )}
      <div className="flex gap-2">
        <button type="button" className={`${big} border-line text-fg-2 hover:bg-raised`} disabled={meet.busy || meet.place === 0} onClick={() => meet.go((p) => p - 1)} title="Previous (←)">
          <Icon name="arrow" className="h-5 w-5 rotate-180" />
          Previous
        </button>
        <button ref={next} type="button" className={`${big} ${acted || !buttons.length ? "border-accent bg-accent text-white hover:bg-accent-hover" : "border-line text-fg hover:bg-raised"}`} disabled={meet.busy} onClick={() => meet.go((p) => p + 1)} title="Next (→)">
          {last ? "Summary" : "Next"}
          <Icon name="arrow" className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

// Past the last comment: how the review stands.
function End({ meet, onFinish }: { meet: ReturnType<typeof useMeeting>; onFinish: (() => void) | null }) {
  const { dr, all } = meet;
  const t = tally(all);
  const big = "h-11 flex-1 justify-center text-base active:scale-[0.98] lg:h-13 lg:text-lg";
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col justify-center gap-4 overflow-y-auto px-4 py-4 lg:gap-8 lg:px-6">
        {all.length ? (
          <>
            <h2 className="text-center text-xl font-bold text-fg lg:text-3xl">{dr!.open ? "That's all of them" : `${dr!.name} is finished`}</h2>
            <ul className="grid grid-cols-3 gap-2" aria-label={`${t.done} done, ${t.open} open, ${t.check} to check`}>
              {(
                [
                  ["done", t.done, "done"],
                  ["open", t.open, "open"],
                  ["to_check", t.check, "to check"],
                ] as const
              ).map(([state, n, label]) => (
                <li key={state} className="rounded-xl border border-line bg-raised/40 px-2 py-3 text-center lg:py-6">
                  <span className="block text-4xl font-bold tabular-nums lg:text-6xl" style={{ color: statusOf(state).color }}>
                    {n}
                  </span>
                  <span className="mt-1 block text-sm font-semibold text-fg-2 lg:text-base">{label}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-center text-base text-muted lg:text-xl">{dr!.open ? "No comments yet. New ones show here by themselves." : "No comments in this Design Review."}</p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2 border-t border-line px-4 py-2.5 lg:px-6 lg:py-4">
        {meet.list.length > 0 && (
          <button type="button" className={`btn ${big}`} disabled={meet.busy} onClick={() => meet.go((p) => p - 1)}>
            <Icon name="arrow" className="h-5 w-5 rotate-180" />
            Previous
          </button>
        )}
        {onFinish ? (
          <button type="button" className={`btn-primary ${big}`} disabled={meet.busy} onClick={onFinish}>
            Finish DR
          </button>
        ) : (
          <button type="button" className={`btn-primary ${big}`} onClick={meet.leave}>
            Leave
          </button>
        )}
      </div>
    </>
  );
}
