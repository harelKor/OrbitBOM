"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { deletePitLine, savePitLine, setPitPhoto } from "@/app/(app)/pit/actions";
import { Dialog } from "@/components/Dialog";
import { PhotoButtons } from "@/components/inventory/photo";
import { LocalTime } from "@/components/ui/LocalTime";
import { askConfirm } from "@/components/ui/useConfirm";
import type { PitLine } from "@/lib/data/pit";
import type { LineRef } from "@/lib/pit/events";
import { STAGES, type PitList } from "@/lib/pit/stages";
import { safeAction } from "@/lib/safeAction";
import { SpareNote } from "./SpareNote";

// The picker's last choice, for a section the list doesn't have.
const OTHER = "\u0000";

type Item = { id: string; name: string };

// The inventory's names, read once a window opens.
function useItems(): Item[] {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/inventory/names", { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then(setItems)
      .catch(() => {}); // no suggestions; the name can still be typed
    return () => stop.abort();
  }, []);
  return items;
}

export const refOf = (line: PitLine): LineRef => (line.spare && line.partId ? { partId: line.partId } : { id: line.id! });

// One line: what it is, how many, where it's packed, its photo and who ticked it. `line` null: a new
// one. A BOM spare's name and amount are the part's own, so only its box and photo change here.
export function LineWindow({
  eventId,
  list,
  line,
  section: startSection,
  sections,
  boxes,
  canEdit,
  onClose,
}: {
  eventId: string;
  list: PitList;
  line: PitLine | null;
  section: string | null;
  sections: string[];
  boxes: string[];
  canEdit: boolean;
  onClose: () => void;
}) {
  const id = useId();
  const items = useItems();
  const [name, setName] = useState(line?.name ?? "");
  const [section, setSection] = useState(line ? (line.section ?? "") : (startSection ?? ""));
  const [otherSection, setOtherSection] = useState(false);
  const [amount, setAmount] = useState(line?.amount ?? "");
  const [box, setBox] = useState(line?.box ?? "");
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const fromBom = !!line?.spare;
  // The name of an inventory item links the line to it. Unchanged, the line keeps its link even
  // before the names have loaded.
  const itemId = line && name === line.name ? line.itemId : (items.find((i) => i.name === name.trim())?.id ?? null);

  const run = (task: () => Promise<{ error?: string }>, after: () => void) =>
    start(async () => {
      setError(null);
      const r = await safeAction(task);
      if (r.error) setError(r.error);
      else after();
    });
  const save = () => run(() => savePitLine(eventId, line ? refOf(line) : null, list, { name, section, amount, box, itemId }), onClose);
  const remove = async () => {
    if (!line?.id || !(await askConfirm({ title: `Delete ${line.name}?`, body: "It goes to Recently deleted for 30 days.", confirm: "Delete", danger: true }))) return;
    run(() => deletePitLine(eventId, line.id!), onClose);
  };
  const photo = preview ?? line?.photoUrl ?? null;
  const picture = photo ?? line?.thumbUrl ?? null;
  const ticks = line ? STAGES.filter((s) => line.ticks[s.key]) : [];

  return (
    <Dialog open onClose={onClose} title={line ? <span translate="no">{line.name}</span> : list === "spares" ? "Add a spare" : "Add a tool"} sheet>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {picture && (
          <span className="thumb-well flex h-52 items-center justify-center overflow-hidden rounded-lg">
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links */}
            <img src={picture} alt="" className="h-full w-full object-contain" />
          </span>
        )}
        {line?.spare && <SpareNote spare={line.spare} />}
        {line && canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <PhotoButtons
              onPhoto={(p) => {
                run(
                  () => setPitPhoto(eventId, refOf(line), p.key),
                  () => setPreview(p.preview),
                );
              }}
            />
            {photo && (
              <button
                type="button"
                className="btn min-h-11"
                disabled={busy}
                onClick={() =>
                  run(
                    () => setPitPhoto(eventId, refOf(line), null),
                    () => setPreview(null),
                  )
                }
              >
                Remove photo
              </button>
            )}
          </div>
        )}
        <fieldset disabled={!canEdit} className="space-y-4">
          {!fromBom && (
            <>
              <label className="block">
                <span className="label">Name</span>
                <input className="input" dir="auto" list={`${id}-items`} value={name} maxLength={200} autoFocus={!line} onChange={(e) => setName(e.target.value)} />
                {itemId && <span className="mt-1 block text-xs text-muted">Linked to the inventory item, with its picture.</span>}
              </label>
              <div className="grid grid-cols-[1fr_8rem] gap-3">
                <label className="block">
                  <span className="label">Section</span>
                  {list === "tools" && !otherSection ? (
                    <select
                      className="input"
                      dir="auto"
                      value={section}
                      onChange={(e) => {
                        if (e.target.value !== OTHER) return setSection(e.target.value);
                        setOtherSection(true);
                        setSection("");
                      }}
                    >
                      <option value="">No section</option>
                      {sections.map((s) => (
                        <option key={s} value={s} translate="no">
                          {s}
                        </option>
                      ))}
                      <option value={OTHER}>New section…</option>
                    </select>
                  ) : (
                    <input className="input" dir="auto" list={`${id}-sections`} value={section} maxLength={80} autoFocus={otherSection} onChange={(e) => setSection(e.target.value)} />
                  )}
                </label>
                <label className="block">
                  <span className="label">Quantity</span>
                  <input className="input" dir="auto" value={amount} maxLength={60} onChange={(e) => setAmount(e.target.value)} />
                </label>
              </div>
            </>
          )}
          <label className="block">
            <span className="label">Packed in</span>
            <input className="input" dir="auto" list={`${id}-boxes`} value={box} maxLength={80} placeholder="Drawer 3" onChange={(e) => setBox(e.target.value)} />
          </label>
        </fieldset>
        <datalist id={`${id}-items`} translate="no">
          {items.map((i) => (
            <option key={i.id} value={i.name} />
          ))}
        </datalist>
        <datalist id={`${id}-sections`} translate="no">
          {sections.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <datalist id={`${id}-boxes`} translate="no">
          {boxes.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        {ticks.length > 0 && (
          <ul className="space-y-1 text-sm text-fg-2">
            {ticks.map((s) => (
              <li key={s.key} className="flex flex-wrap gap-x-2">
                <span className="font-semibold">{s.label}</span>
                {line!.ticks[s.key]!.by && <span translate="no">{line!.ticks[s.key]!.by}</span>}
                <span className="text-muted">
                  <LocalTime at={line!.ticks[s.key]!.at} />
                </span>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
        {canEdit && (
          <div className="flex items-center justify-between gap-2">
            <button type="submit" className="btn-primary min-h-11" disabled={busy || !name.trim()}>
              {line ? "Save" : "Add"}
            </button>
            {line?.id && !(line.spare && line.spare.need > 0) && (
              <button type="button" className="btn-danger min-h-11" disabled={busy} onClick={remove}>
                Delete
              </button>
            )}
          </div>
        )}
      </form>
    </Dialog>
  );
}
