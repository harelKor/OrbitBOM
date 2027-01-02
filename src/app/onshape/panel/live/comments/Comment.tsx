"use client";

import { useEffect, useState } from "react";
import { assignReviewComment, replyToReviewComment, saveReviewSnip, setReviewCommentStatus, type CommentResult } from "@/app/(app)/review-comments-actions";
import { CommentText } from "@/components/review/CommentText";
import { ForSelect } from "@/components/review/ForSelect";
import { SnipPicture } from "@/components/review/Snip";
import { Avatar } from "@/components/ui/Avatar";
import { LocalTime } from "@/components/ui/LocalTime";
import type { LiveComment } from "@/lib/panel/live";
import { allowedStatuses, isActive, needsNote, statusOf, type CommentStatus } from "@/lib/reviews/status";
import { safeAction } from "@/lib/safeAction";
import { Close } from "../Close";
import { BigSnip } from "./BigSnip";
import type { StripProps } from "../strip";
import { versionHere } from "./fixed";
import { LinkChips } from "./LinkChips";
import { useGo } from "./useGo";

// A comment in Onshape, answered and moved on right here (plan/onshape-extension.md): beside its pin, or in the strip with
// an old copy of the extension or no pin. `turn`: the model turns to it. `onDraft`: something is being written.
export function Comment({ b, live, reload, big, c, turn = true, onDraft, onAll, onClose }: Omit<StripProps, "query"> & { query?: string; c: LiveComment; turn?: boolean; onDraft?: (on: boolean) => void; onAll: () => void; onClose: () => void }) {
  const { links, error: lost, press, view } = useGo(b, live, c, !turn);
  const [answer, setAnswer] = useState("");
  const [back, setBack] = useState<CommentStatus | null>(null); // a mentor sending it back writes why
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picture, setPicture] = useState(false);
  const writing = !!answer.trim() || !!why.trim();
  useEffect(() => onDraft?.(writing), [onDraft, writing]);
  const me = live?.me ?? null;
  const author = !!me && c.authorId === me.id;
  const states = me ? allowedStatuses(c.state, { team: me.team, approver: me.approver, author }) : [];

  async function run(what: () => Promise<CommentResult>, then?: () => void) {
    setBusy(true);
    setError(null);
    const r = await safeAction(what);
    setBusy(false);
    if (r.error) return setError(r.error);
    then?.();
    reload();
    b.tell({ type: "again" });
  }
  const move = (to: CommentStatus, note = "") =>
    run(
      async () => setReviewCommentStatus(c.id, to, note, isActive(to) ? null : await versionHere(b, c)),
      () => {
        setBack(null);
        setWhy("");
        if (to === "done") onClose(); // done ones have no pin
      },
    );

  const enter = (send: () => void) => (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    send();
  };
  const reply = () => answer.trim() && !busy && void run(() => replyToReviewComment(c.id, answer), () => setAnswer(""));
  const sendBack = () => back && why.trim() && !busy && void move(back, why);

  return (
    <div
      className="space-y-2 border-b border-line p-3"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !picture && !answer.trim() && !why.trim()) onClose();
      }}
    >
      <div className="flex items-center gap-2 text-xs text-muted">
        <Avatar name={c.author ?? "?"} src={c.avatar} size={22} />
        <span className="min-w-0 truncate">
          <b translate="no" className="text-fg-2">
            {c.ai ? "Claude" : (c.author ?? "Someone")}
          </b>{" "}
          · <LocalTime at={c.at} style="ago" />
          {c.systemName && <span translate="no"> · {c.systemName}</span>}
        </span>
        <Close onClose={onClose} />
      </div>
      {/* Of the screen: this page is only as tall as the comment itself. */}
      <div className="space-y-2 overflow-y-auto" style={{ maxHeight: Math.round(screen.availHeight * 0.5) }}>
        <p dir="auto" className="text-base break-words whitespace-pre-wrap">
          <CommentText c={c} />
        </p>
        {c.snip?.url && (
          <button type="button" onClick={() => setPicture(true)} title="Open the picture" className="block w-full overflow-hidden rounded-md border border-line hover:border-accent/60">
            <SnipPicture src={c.snip.url} w={c.snip.w} h={c.snip.h} strokes={c.snip.strokes} />
          </button>
        )}
        {c.thread.length > 0 && (
          <ul className="space-y-1.5 border-s-2 border-line ps-2 text-sm">
            {c.thread.map((r) => (
              <li key={r.id}>
                <b translate="no" className="text-fg-2">
                  {r.ai ? "Claude" : (r.author ?? "Someone")}
                </b>{" "}
                <span dir="auto" className="break-words whitespace-pre-wrap">
                  <CommentText c={r} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {b.bridge >= 2 && <LinkChips c={c} links={links} onPress={press} />}
      {lost && <p className="text-xs text-warn">Couldn&apos;t show it on the model: {lost}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          value={c.state}
          disabled={busy || !states.length}
          aria-label="Status"
          onChange={(e) => {
            const to = e.target.value as CommentStatus;
            if (needsNote(c.state, to, { mentor: !!me?.isMentor })) setBack(to);
            else void move(to);
          }}
          className="h-7 cursor-pointer rounded-full border-0 px-2 text-[0.6875rem] font-semibold text-white disabled:opacity-60"
          style={{ background: c.color }}
        >
          {[c.state, ...states].map((s) => (
            <option key={s} value={s} className="bg-surface text-fg">
              {statusOf(s).label}
            </option>
          ))}
        </select>
        <ForSelect value={c.assignedTo} disabled={busy || !me || !(me.team || author || !c.assignedTo || c.assignedTo.id === me.id)} onChange={(to) => void run(() => assignReviewComment(c.id, to?.id ?? null))} className="h-7" />
        {c.fixedIn && !isActive(c.state) && <span className="text-xs text-fg-2">{`Fixed in ${c.fixedIn.name}`}</span>}
      </div>
      {back ? (
        <div className="flex gap-1.5">
          <input autoFocus dir="auto" value={why} maxLength={2000} onChange={(e) => setWhy(e.target.value)} onKeyDown={enter(sendBack)} placeholder="Why isn't it done?" className="input h-8 min-w-0 flex-1 text-xs" />
          <button type="button" onClick={() => setBack(null)} className="btn h-8 px-2.5 text-xs active:scale-[0.98]">
            Cancel
          </button>
          <button type="button" onClick={sendBack} disabled={busy || !why.trim()} className="btn-primary h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-60">
            Send back
          </button>
        </div>
      ) : (
        <div className="flex gap-1.5">
          <input dir="auto" value={answer} maxLength={2000} onChange={(e) => setAnswer(e.target.value)} onKeyDown={enter(reply)} placeholder="Reply" aria-label="Reply" className="input h-9 min-w-0 flex-1" />
          {answer.trim() && (
            <button type="button" onClick={reply} disabled={busy} className="btn-primary h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-60">
              {busy ? "Saving…" : "Send"}
            </button>
          )}
        </div>
      )}
      {picture && c.snip && (
        <BigSnip
          big={big}
          title={
            <span translate="no" dir="auto" className="block truncate">
              {c.body || "Snip"}
            </span>
          }
          src={c.snip.url}
          w={c.snip.w}
          h={c.snip.h}
          initial={c.snip.strokes.map((s, i) => ({ ...s, from: i }))}
          me={me?.id ?? ""}
          isAuthor={author}
          saving={busy}
          error={error}
          onClose={() => setPicture(false)}
          onConfirm={(lines) => {
            const own = lines.filter((l) => l.by === me?.id).map(({ c: color, s, p }) => ({ c: color, s, p }));
            const keep = lines.filter((l) => l.by !== me?.id && l.from !== undefined).map((l) => l.from!);
            void run(() => saveReviewSnip(c.id, own, keep), () => setPicture(false));
          }}
        />
      )}
      {error && <p className="text-xs text-bad">{error}</p>}
      <div className="flex gap-1.5">
        {!turn && (
          <button type="button" onClick={view} className="btn h-8 flex-1 justify-center text-xs active:scale-[0.98]" title="Turn the model to how it was when the comment was written">
            Its view
          </button>
        )}
        <button type="button" onClick={onAll} className="btn h-8 flex-1 justify-center text-xs active:scale-[0.98]">
          All comments
        </button>
      </div>
    </div>
  );
}
