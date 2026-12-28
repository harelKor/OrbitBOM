"use client";

import { useState, useTransition } from "react";
import { addToLendAction, borrowFromTeam, deleteLendAction, editLend, lendToTeam, returnLentItems } from "@/app/(app)/inventory/lending/actions";
import { Dialog } from "@/components/Dialog";
import { useCan } from "@/components/shell/ModeContext";
import { StepButton } from "@/components/ui/Stepper";
import { Icon } from "@/components/ui/Icon";
import { askConfirm } from "@/components/ui/useConfirm";
import type { Lend, MemberOption } from "@/lib/data/lends";
import { safeAction } from "@/lib/safeAction";
import { PhotoButtons } from "../photo";
import { localDay } from "./dates";
import { afterGiveBack } from "./giveBack";

// One picked item in the window: how many go, at most what's on the shelf. `custom`: a part that
// isn't on the shelf, by name only (its − at 1 takes it off the list), with the photo it may have
// been given (`photoKey`, already uploaded; `thumbUrl` is its preview).
// `made`: a borrow's item made with New item.
export type PickRow = { id: string; name: string; thumbUrl: string | null; max: number; count: number; custom?: boolean; photoKey?: string | null; made?: boolean };

const NEW_PROJECT = "new:project"; // the list's "+ New project": a name typed here, not one of the app's projects

// The lend window (Harel, 2026-12-04).
// new: after Lend to team's Next: the picked items with their counts, the team, the day lent
//   (today), the return date, Add note and the member in touch with the team.
// add: after the open card's +: just the picked items, onto that lend.
// edit: the card's ✏: the team, dates, note and contact, with Return all and Delete.
// `direction` "in": a borrow (Lend to us, Harel 2026-12-17): the picks come onto the shelf, Return
// all gives everything back.
export function LendWindow({
  mode,
  direction,
  rows = [],
  onCount,
  lend,
  members,
  projects,
  onClose,
  onDone,
}: {
  mode: "new" | "add" | "edit";
  direction?: "out" | "in";
  rows?: PickRow[];
  onCount?: (id: string, count: number) => void;
  lend?: Pick<Lend, "id" | "team" | "lentOn" | "returnBy" | "note" | "contactId"> & { out?: number; direction?: Lend["direction"]; kind?: Lend["kind"] };
  members: MemberOption[];
  projects?: string[]; // a lend to one of our projects (Harel, 2026-12-27): `team` is its name
  onClose: () => void;
  onDone: (lendId: string | null) => void;
}) {
  const discard = useCan("discard");
  const inward = (direction ?? lend?.direction) === "in";
  const use = lend?.kind === "use"; // `team` says what it's for (Take → Else, Harel 2026-12-27)
  const [team, setTeam] = useState(lend?.team ?? "");
  const [newProject, setNewProject] = useState("");
  const [lentOn, setLentOn] = useState(lend?.lentOn ?? localDay());
  const [returnBy, setReturnBy] = useState(lend?.returnBy ?? "");
  const [note, setNote] = useState(lend?.note ?? "");
  const [noteOpen, setNoteOpen] = useState(!!lend?.note);
  const [contactId, setContactId] = useState(lend?.contactId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const going = rows.filter((r) => r.count > 0);
  const naming = !!projects && team === NEW_PROJECT;
  const to = (naming ? newProject : team).trim();
  const fields = () => ({ team: to, lentOn, returnBy: returnBy || null, note: note.trim() || null, contactId: contactId || null });
  const picks = () => going.map((r) => (r.custom ? { name: r.name, count: r.count, imagePath: r.photoKey ?? null } : { itemId: r.id, count: r.count, ...(r.made && { made: true }) }));

  const run = (task: () => Promise<{ error?: string; id?: string; leftovers?: { id: string; name: string }[]; short?: number }>) =>
    startTransition(async () => {
      setError(null);
      const r = await safeAction(task);
      if (r.error) return setError(r.error);
      onDone(r.id ?? null);
      if (inward) await afterGiveBack(r, discard);
    });
  const confirm = () => {
    if (mode !== "edit" && !going.length) return setError("Pick at least one item.");
    if (mode !== "add" && !to) return setError(naming ? "Name the project." : projects ? "Pick a project." : use ? "Write what it's for." : "Write the team's number or name.");
    if (mode === "new") run(() => (inward ? borrowFromTeam(fields(), picks()) : lendToTeam(fields(), picks(), !!projects)));
    else if (mode === "add") run(() => addToLendAction(lend!.id, picks()));
    else run(() => editLend(lend!.id, fields()));
  };
  const returnAll = async () => {
    const ask = inward
      ? { title: `Give everything back to ${lend!.team}?`, body: "Every item still borrowed leaves the shelf (as many as are there).", confirm: "Give back all" }
      : { title: `Return everything from ${lend!.team}?`, body: "Every item still out goes back on the shelf.", confirm: "Return all" };
    if (!(await askConfirm(ask))) return;
    run(() => returnLentItems(lend!.id, null));
  };
  const remove = async () => {
    const body = !lend?.out ? "This can't be undone." : inward ? "Whatever is still here leaves the shelf first. This can't be undone." : "Whatever is still out goes back on the shelf first. This can't be undone.";
    if (!(await askConfirm({ title: inward ? `Delete the borrow from ${lend!.team}?` : `Delete the lend to ${lend!.team}?`, body, confirm: "Delete", danger: true }))) return;
    run(async () => {
      const r = await deleteLendAction(lend!.id);
      return r.error ? r : { id: undefined };
    });
  };

  const title = inward
    ? mode === "new"
      ? "Lend to us"
      : mode === "add"
        ? `Add to ${lend?.team ?? "the borrow"}`
        : `Borrowed from ${lend?.team ?? "team"}`
    : mode === "new"
      ? projects ? "Lend to project" : "Lend to team"
      : mode === "add"
        ? `Add to ${lend?.team ?? "the lend"}`
        : use
          ? lend!.team
          : `Lend to ${lend?.team ?? "team"}`;
  return (
    <Dialog open onClose={onClose} title={title} sheet>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          confirm();
        }}
      >
        {mode !== "edit" && (
          <ul className="max-h-[38vh] space-y-1.5 overflow-y-auto pr-1">
            {rows.map((r) => (
              <li key={r.id} className={`flex items-center gap-3 rounded-lg border border-line bg-raised/40 p-1.5`}>
                <span className="thumb-well flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md">
                  {r.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
                    <img src={r.thumbUrl} alt="" className="h-full w-full object-contain p-0.5" />
                  ) : (
                    <Icon name="box" className="h-5 w-5 text-subtle" />
                  )}
                </span>
                <span dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold text-fg" title={r.name}>
                  <span translate="no">{r.name}</span>
                  {r.custom && <span className="block text-[0.6875rem] font-normal text-muted">Custom part</span>}
                  {r.made && <span className="block text-[0.6875rem] font-normal text-muted">New item</span>}
                </span>
                <StepButton step={-1} label={`One ${r.name} less`} disabled={!r.custom && r.count <= 1} onClick={() => onCount?.(r.id, r.count - 1)} />
                <span className="w-12 text-center font-mono text-sm font-semibold tabular-nums">
                  {r.count}
                  {!r.custom && !inward && <span className="text-xs text-muted">/{r.max}</span>}
                </span>
                <StepButton step={1} label={`One ${r.name} more`} disabled={r.count >= r.max} onClick={() => onCount?.(r.id, r.count + 1)} />
              </li>
            ))}
          </ul>
        )}

        {mode !== "add" && (
          <>
            <div>
              <label className="label" htmlFor="lend-team">
                {projects ? "Project" : use ? "What is it for?" : "Team number or name"}
              </label>
              {projects ? (
                <>
                <select id="lend-team" value={team} onChange={(e) => setTeam(e.target.value)} className="input" required>
                  <option value="">Pick a project</option>
                  {/* The one it was lent to stays, renamed or put away since. */}
                  {[...new Set([...(lend?.team ? [lend.team] : []), ...projects])].map((p) => (
                    <option key={p} value={p} translate="no">
                      {p}
                    </option>
                  ))}
                  <option value={NEW_PROJECT}>+ New project</option>
                </select>
                {naming && <input dir="auto" aria-label="Project's name" value={newProject} onChange={(e) => setNewProject(e.target.value)} placeholder="Project's name" className="input mt-2" autoComplete="off" maxLength={120} autoFocus />}
                </>
              ) : (
                <input id="lend-team" value={team} onChange={(e) => setTeam(e.target.value)} placeholder={use ? "e.g. School open day" : "e.g. 5654 or Almost Famous"} className="input" autoComplete="off" maxLength={120} />
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="label" htmlFor="lend-on">
                  {inward ? "Came on" : use ? "Taken on" : "Lent on"}
                </label>
                <input id="lend-on" type="date" value={lentOn} onChange={(e) => setLentOn(e.target.value)} className="input" required />
              </div>
              <div className="min-w-0">
                <label className="label" htmlFor="lend-back">
                  {inward ? "Give back by" : "Return by"}
                </label>
                <input id="lend-back" type="date" value={returnBy} min={lentOn} onChange={(e) => setReturnBy(e.target.value)} className="input" />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="lend-contact">
                {use || projects ? "Who has it" : "In contact with the team"}
              </label>
              <select id="lend-contact" value={contactId} onChange={(e) => setContactId(e.target.value)} className="input">
                <option value="">Nobody yet</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id} translate="no">
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            {noteOpen ? (
              <div>
                <label className="label" htmlFor="lend-note">
                  Note
                </label>
                <textarea id="lend-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} className="input" autoFocus={!lend?.note} />
              </div>
            ) : (
              <button type="button" className="btn min-h-10 active:scale-[0.98]" onClick={() => setNoteOpen(true)}>
                <Icon name="note" className="h-4 w-4" /> Add note
              </button>
            )}
          </>
        )}

        {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {mode === "edit" && (
            <>
              {!!lend?.out && (
                <button type="button" className="btn min-h-11 active:scale-[0.98]" disabled={busy} onClick={returnAll}>
                  {inward ? "Give back all" : "Return all"}
                </button>
              )}
              {discard && (
                <button type="button" className="btn min-h-11 text-rose-600 active:scale-[0.98]" disabled={busy} onClick={remove}>
                  Delete
                </button>
              )}
            </>
          )}
          <span className="ml-auto" />
          <button type="button" className="btn min-h-11 active:scale-[0.98]" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary min-h-11 active:scale-[0.98]" disabled={busy || (mode !== "edit" && !going.length)}>
            {mode === "edit" ? "Save" : `Confirm${going.length ? ` (${going.reduce((n, r) => n + r.count, 0)})` : ""}`}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

// Add custom part (Lend to team's bar): a part that isn't on the shelf, by name and count. It moves
// no stock (Harel, 2026-12-04).
export type CustomPhoto = { key: string; preview: string };
export function CustomPartWindow({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, count: number, photo: CustomPhoto | null) => void }) {
  const [name, setName] = useState("");
  const [count, setCount] = useState(1);
  // An optional picture (Harel, 2026-12-04), uploaded as soon as it's taken, like an item's photo.
  const [photo, setPhoto] = useState<CustomPhoto | null>(null);
  return (
    <Dialog open onClose={onClose} title="Add custom part" sheet>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onAdd(name.trim(), count, photo);
        }}
      >
        <p className="text-sm text-muted">For a part that isn&apos;t on the shelf. It goes on the lend by name and changes no stock.</p>
        <div>
          <label className="label" htmlFor="custom-name">
            Part
          </label>
          <input id="custom-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kraken X60 with pinion" className="input" maxLength={200} autoComplete="off" autoFocus />
        </div>
        <div className="flex items-center gap-3">
          <span className="label mb-0">How many</span>
          <StepButton step={-1} disabled={count <= 1} onClick={() => setCount((c) => Math.max(1, c - 1))} />
          <span className="w-10 text-center font-mono text-sm font-semibold tabular-nums">{count}</span>
          <StepButton step={1} onClick={() => setCount((c) => c + 1)} />
        </div>
        <div>
          <span className="label">Picture (optional)</span>
          <div className="flex items-center gap-3">
            {photo && (
              <span className="thumb-well flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview */}
                <img src={photo.preview} alt="" className="h-full w-full object-contain" />
              </span>
            )}
            <PhotoButtons compact onPhoto={setPhoto} />
          </div>
        </div>
        <div className="flex items-center justify-end gap-2">
          <button type="button" className="btn min-h-11 active:scale-[0.98]" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary min-h-11 active:scale-[0.98]" disabled={!name.trim()}>
            Add
          </button>
        </div>
      </form>
    </Dialog>
  );
}
