"use client";

import { LocalTime } from "@/components/ui/LocalTime";

// What the panel's pages and the strip share (Harel, 2027-01-02): a part of a page, a line that goes from one version to
// another with its button, and what a change in Onshape is doing, did, and its Put back.

export function Section({ title, n, right, children }: { title: string; n?: number; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="border-b border-line pb-2">
      <div className="flex min-h-11 items-center gap-2 px-3 pt-1">
        <h2 className="min-w-0 flex-1 text-sm font-semibold">
          {title}
          {n !== undefined && <span className="ms-1.5 font-normal text-muted tabular-nums">{n}</span>}
        </h2>
        {right}
      </div>
      {children}
    </section>
  );
}

// "V8 → V9", the old one quiet.
export const Versions = ({ at, to, warn = false }: { at: string | null; to: string | null; warn?: boolean }) => (
  <span className="shrink-0 text-xs text-muted tabular-nums" translate="no">
    {at && <span className={warn ? "text-warn" : ""}>{at}</span>}
    {at && to && " → "}
    {to && <b className="text-fg">{to}</b>}
  </span>
);

export const Doing = ({ text }: { text: string }) => (
  <p className="flex items-center gap-2 font-semibold">
    <span className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent" />
    <span className="min-w-0 truncate">{text}…</span>
  </p>
);

// Under the head, kept in sight: nothing while there is nothing to say.
export function Status({ doing, undo, onUndo, children }: { doing: string | null; undo: { what: string; at: string } | null; onUndo?: () => void; children?: React.ReactNode }) {
  if (!doing && !undo && !children) return null;
  return (
    <div className="sticky top-12 z-10 space-y-2 border-b border-line bg-raised px-3 py-2.5" role="status">
      {doing ? (
        <Doing text={doing} />
      ) : (
        <>
          {children}
          {undo && onUndo && (
            <div className="flex items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 truncate text-muted" title={undo.what}>
                <span translate="no">{undo.what}</span>, <LocalTime at={undo.at} style="ago" />
              </span>
              <button onClick={onUndo} className="btn h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]">
                Put back
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
