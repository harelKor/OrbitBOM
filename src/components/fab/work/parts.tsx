"use client";

import { useState } from "react";
import { collageGrid } from "@/components/fab/collage";
import { Dialog } from "@/components/Dialog";
import { partTitle, type CardPart } from "@/components/bom/types";
import { Icon } from "@/components/ui/Icon";

// Small pieces the Work view's list and job share.

// One to four of a job's pictures.
export function Thumbs({ parts, className }: { parts: CardPart[]; className: string }) {
  const shown = parts.slice(0, 4);
  return (
    <span className={`thumb-well thumb-made grid shrink-0 gap-px overflow-hidden rounded-xl ${className}`} style={collageGrid(shown.length)}>
      {shown.map((p) => (
        <span key={p.id} className="flex min-h-0 min-w-0 items-center justify-center">
          {p.thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
            <img src={p.thumbUrl} alt="" loading="lazy" className="h-full w-full object-contain p-1" />
          ) : (
            <Icon name="box" className="h-5 w-5 text-slate-400" />
          )}
        </span>
      ))}
    </span>
  );
}

const TONES = {
  plain: "border-line-strong bg-raised text-fg-2",
  mine: "border-sky-500/60 bg-sky-500/15 text-sky-800 dark:text-sky-200",
  red: "border-red-600 bg-red-600 text-white",
  orange: "border-orange-500/70 bg-orange-500/15 text-orange-800 dark:text-orange-200",
  green: "border-emerald-600/60 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
};
export function Tag({ tone = "plain", children, data = false }: { tone?: keyof typeof TONES; children: React.ReactNode; data?: boolean }) {
  return (
    <span translate={data ? "no" : undefined} className={`inline-flex max-w-full items-center truncate rounded-full border px-2 py-0.5 text-xs font-semibold ${TONES[tone]}`}>
      {children}
    </span>
  );
}

// What a member reports about a part, added to its note, where the CAD Team and the shop both see
// it. The words picked come first, so a list of notes reads at a glance.
const KINDS = ["Broke or came out wrong", "Drawing isn't clear", "No material", "Something else"] as const;
export function ProblemWindow({ part, me, onSave, onClose }: { part: CardPart; me: string; onSave: (note: string) => void; onClose: () => void }) {
  const [kind, setKind] = useState<(typeof KINDS)[number] | null>(null);
  const [text, setText] = useState("");
  const ready = !!kind && (kind !== "Something else" || !!text.trim());
  const day = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "numeric" });
  return (
    <Dialog open onClose={onClose} title="Report a problem" sheet>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          const line = `⚠ ${kind === "Something else" ? text.trim() : [kind, text.trim()].filter(Boolean).join(": ")} (${me}, ${day})`;
          onSave([part.note?.trim(), line].filter(Boolean).join("\n"));
          onClose();
        }}
      >
        <p translate="no" className="text-sm font-semibold">
          {partTitle(part)}
        </p>
        <div role="radiogroup" aria-label="What happened?" className="grid gap-2">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={`press min-h-12 rounded-xl border px-4 text-left text-base font-semibold active:scale-[0.98] ${kind === k ? "border-accent bg-accent/10 text-fg" : "border-line-strong bg-surface text-fg-2"}`}
            >
              {k}
            </button>
          ))}
        </div>
        <label className="block text-sm text-muted">
          Details
          <textarea dir="auto" value={text} onChange={(e) => setText(e.target.value)} rows={2} className="input mt-1 w-full" />
        </label>
        <p className="text-xs text-subtle">It&apos;s added to the part&apos;s note. The CAD Team sees it there.</p>
        <button type="submit" disabled={!ready} className="btn-primary h-12 w-full justify-center text-base disabled:opacity-50">
          Save
        </button>
      </form>
    </Dialog>
  );
}
