"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { openIssue, startIssuePhoto, type EarlierIssue } from "@/app/(app)/robots/[robotId]/issues/actions";
import { Dialog } from "@/components/Dialog";
import { PhotoButtons } from "@/components/inventory/photo";
import { Chip } from "@/components/ui/Chip";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { Segmented } from "@/components/ui/Segmented";
import { Stepper } from "@/components/ui/Stepper";
import { toast } from "@/components/ui/Toaster";
import { bestFix, DURING, fixOptions, MAX_PHOTOS, MAX_TEXT, type During, type FixKind, type InPlace, type IssueAbout, type IssueKind } from "@/lib/issues/rules";
import { safeAction } from "@/lib/safeAction";
import { FixChoice } from "./FixChoice";

export type BrokePart = { partId: string; name: string; quantity: number; robotId: string; inPlace: InPlace; before: EarlierIssue[] };
type Props =
  | { part: BrokePart; robotId?: undefined; systems?: undefined }
  // + New issue: about a system, the wiring or the whole robot; a part's own is opened from its window.
  | { part?: undefined; robotId: string; systems: { id: string; name: string }[] };

// The event is typed once and remembered on this phone.
const EVENT_KEY = "orbit:issue-event";

// This broke (plan/robot-issues.md): made for a phone in the pit. A photo or a line is enough; the
// rest is already picked or can wait.
export function BrokeWindow({ part, robotId, systems, onClose, onSaved }: Props & { onClose: () => void; onSaved: (id: string) => void }) {
  const [photos, setPhotos] = useState<{ key: string; preview: string }[]>([]);
  const [what, setWhat] = useState("");
  const [kind, setKind] = useState<IssueKind>("broke");
  const [about, setAbout] = useState<Exclude<IssueAbout, "part">>("system");
  const [systemId, setSystemId] = useState("");
  const [during, setDuring] = useState<During | null>(null);
  const [event, setEvent] = useState("");
  const [match, setMatch] = useState("");
  const [n, setN] = useState(1);
  // Follows what's best for the count until a choice is tapped.
  const [picked, setPicked] = useState<{ fix: FixKind | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  useEffect(() => {
    try {
      const saved = localStorage.getItem(EVENT_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the phone's own memory, read once it's in the browser
      if (saved) setEvent(saved);
    } catch {}
  }, []);

  const place = part?.inPlace;
  const stillOk = !picked || picked.fix === null || (place && fixOptions(place, n).some((o) => o.key === picked.fix && o.ok));
  const fix = !place ? null : picked && stillOk ? picked.fix : bestFix(place, n);

  const save = () =>
    start(async () => {
      setError(null);
      if (!what.trim() && !photos.length) return setError("Add a photo or write what happened.");
      if (!part && about === "system" && !systemId) return setError("Pick the system.");
      try {
        if (event.trim()) localStorage.setItem(EVENT_KEY, event.trim());
      } catch {}
      const r = await safeAction(() =>
        openIssue({
          robotId: part?.robotId ?? robotId,
          about: part ? "part" : about,
          kind: part ? "broke" : kind,
          systemId: part || about === "robot" ? null : systemId || null,
          partId: part?.partId ?? null,
          what,
          photos: photos.map((p) => p.key),
          quantity: n,
          during,
          event: during === "match" || during === "practice" ? event || null : null,
          match: during === "match" ? match || null : null,
          fix,
        }),
      );
      // The window stays with what was typed and its photos, to try again.
      if (r.error || !r.id) return setError(r.error ?? "Not saved. Check the connection and try again.");
      toast(fix === "spare" && place ? `Saved. ${place.spares - n} spare${place.spares - n === 1 ? "" : "s"} left.` : "Saved.");
      onSaved(r.id);
    });

  const last = part?.before[0];
  return (
    <Dialog
      open
      onClose={onClose}
      sheet
      title={
        part ? (
          <span>
            <span>This broke:</span> <span translate="no">{part.name}</span>
          </span>
        ) : (
          "New issue"
        )
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {last && (
          <p className="rounded-lg border border-amber-400/60 bg-amber-400/10 px-3 py-2 text-sm text-fg-2">
            <strong>{part.before.length === 1 ? "Broke once before" : `Broke ${part.before.length} times before`}</strong>
            {", "}
            <span>last on</span> <LocalTime at={last.happenedAt} style="day" /> <span translate="no">({last.robot})</span>.{" "}
            <Link href={`/robots/${last.robotId}/issues?open=${last.id}`} className="font-semibold text-accent underline-offset-2 hover:underline">
              See it
            </Link>
          </p>
        )}

        {!part && (
          <div className="space-y-3">
            <Segmented
              label="Kind"
              value={kind}
              onChange={setKind}
              options={[
                { value: "broke", label: "Broke" },
                { value: "change", label: "Something to change" },
              ]}
            />
            <Segmented
              label="About"
              value={about}
              onChange={setAbout}
              options={[
                { value: "system", label: "System" },
                { value: "wiring", label: "Wiring" },
                { value: "robot", label: "Whole robot" },
              ]}
            />
            {about !== "robot" && (
              <select className="input min-h-11 w-full" value={systemId} onChange={(e) => setSystemId(e.target.value)} aria-label="System">
                <option value="">
                  {about === "system" ? "Pick the system" : "Any system"}
                </option>
                {systems.map((s) => (
                  <option key={s.id} translate="no" value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
            <p className="text-xs text-muted">One part broke? Open the part and press This broke.</p>
          </div>
        )}

        <div className="space-y-2">
          {photos.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {photos.map((p) => (
                <li key={p.key} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element -- the phone's own picture */}
                  <img src={p.preview} alt="" className="h-24 w-24 rounded-lg object-cover" />
                  <button
                    type="button"
                    aria-label="Remove photo"
                    onClick={() => setPhotos((l) => l.filter((x) => x.key !== p.key))}
                    className="press absolute -top-2 -right-2 flex h-9 w-9 items-center justify-center rounded-full bg-surface text-fg shadow-md active:scale-[0.98]"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          {photos.length < MAX_PHOTOS && <PhotoButtons startUpload={startIssuePhoto} onPhoto={(p) => setPhotos((l) => [...l, p].slice(0, MAX_PHOTOS))} />}
        </div>

        <textarea dir="auto" className="input min-h-16 w-full" rows={2} maxLength={MAX_TEXT} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="What happened" aria-label="What happened" />

        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {DURING.map((d) => (
              <Chip key={d.key} on={during === d.key} onClick={() => setDuring((v) => (v === d.key ? null : d.key))}>
                {d.label}
              </Chip>
            ))}
          </div>
          {(during === "match" || during === "practice") && (
            <div className="flex gap-2">
              <input dir="auto" className="input min-h-11 min-w-0 flex-1" maxLength={80} value={event} onChange={(e) => setEvent(e.target.value)} placeholder="Event (optional)" aria-label="Event (optional)" />
              {during === "match" && <input className="input min-h-11 w-28" maxLength={40} value={match} onChange={(e) => setMatch(e.target.value)} placeholder="Match" aria-label="Match" />}
            </div>
          )}
        </div>

        {part && part.quantity > 1 && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-fg-2">How many broke</span>
            <Stepper onStep={(d) => setN((v) => Math.min(part.quantity, Math.max(1, v + d)))} canLess={n > 1} quiet>
              <span className="min-w-12 text-center font-mono text-sm font-semibold tabular-nums">
                {n}/{part.quantity}
              </span>
            </Stepper>
          </div>
        )}

        {place && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-fg-2">What goes in its place</h3>
            <FixChoice place={place} n={n} value={fix} onPick={(f) => setPicked({ fix: f })} />
          </div>
        )}

        {error && <Notice tone="error">{error}</Notice>}
        <button type="submit" disabled={busy} className="btn-primary min-h-12 w-full justify-center text-base active:scale-[0.98]">
          {busy ? "Saving…" : error ? "Try again" : "Save"}
        </button>
      </form>
    </Dialog>
  );
}
