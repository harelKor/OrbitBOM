"use client";

import { useRef, useState, useTransition } from "react";
import { addCategory, deleteCategory, moveCategory, saveCategory } from "@/app/(app)/inventory/actions";
import { CATEGORY_GROUPS, DEFAULT_GROUP, groupOf } from "@/config/inventory";
import { Chevron } from "@/components/ui/Chevron";
import { DEFAULT_NAME, withBoreList, type CategoryField } from "@/lib/inventory/categories";
import type { InvCategory, Item, Location } from "./types";
import { LocationPicker, PlaceTag } from "./LocationPicker";
import { askConfirm } from "@/components/ui/useConfirm";
import { safeAction } from "@/lib/safeAction";

const KINDS: { id: CategoryField["kind"]; label: string }[] = [
  { id: "number", label: "Number" },
  { id: "text", label: "Text" },
  { id: "options", label: "Options" },
  { id: "material", label: "Material" },
];
// Kind "Global Bore list" is an options field on the list (`list: "bores"`), not a kind of its own.
const BORE_KIND = "bores";

// Category settings (Harel, 2026-10-23), on the Settings page since 2026-10-28. Each change saves
// by itself a moment later; there is no Save button and nothing jumps. A field that items use can
// be hidden but not deleted, so their values aren't lost.
export function CategorySettings({
  categories,
  baseMaterials,
  bores,
  locations,
  items,
}: {
  categories: InvCategory[];
  baseMaterials: string[];
  bores: string[];
  locations: Location[];
  items: Pick<Item, "category" | "specs">[];
}) {
  const [selected, setSelected] = useState<string | null>(categories[0]?.id ?? null);
  const [drafts, setDrafts] = useState<Record<string, InvCategory>>({});
  // Groups shown open; at first only the picked category's (Harel, 2026-11-12).
  const [open, setOpen] = useState<Set<string>>(() => new Set(categories[0] ? [groupOf(categories[0].group)] : []));
  const [status, setStatus] = useState<{ error?: string; saving?: boolean; saved?: boolean }>({});
  const [newName, setNewName] = useState("");
  const [, startTransition] = useTransition();
  // One wait per category: an edit to B mustn't call off A's save (audit 2026-11-25, SET-3).
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const cat = selected ? (drafts[selected] ?? categories.find((c) => c.id === selected)) : undefined;
  const used = (fieldId: string) => !!cat && items.some((i) => i.category === cat.id && i.specs[fieldId]);

  const change = (next: InvCategory) => {
    setDrafts((d) => ({ ...d, [next.id]: next }));
    setStatus({ saving: true });
    clearTimeout(timers.current.get(next.id));
    timers.current.set(next.id, setTimeout(
      () =>
        startTransition(async () => {
          const r = await safeAction(() => saveCategory(next));
          setStatus(r.error ? { error: r.error } : { saved: true });
        }),
      600,
    ));
  };
  const setField = (i: number, f: Partial<CategoryField>) => cat && change({ ...cat, fields: cat.fields.map((x, j) => (j === i ? { ...x, ...f } : x)) });
  const moveField = (i: number, by: number) => {
    if (!cat || i + by < 0 || i + by >= cat.fields.length) return;
    const fields = [...cat.fields];
    [fields[i], fields[i + by]] = [fields[i + by], fields[i]];
    change({ ...cat, fields });
  };
  // Drag a field by its ⠿ handle onto another field to put it there.
  const [drag, setDrag] = useState<{ from: number; armed: boolean; over: number | null } | null>(null);
  const dropField = (to: number) => {
    if (!cat || !drag || drag.from === to) return setDrag(null);
    const fields = [...cat.fields];
    const [moved] = fields.splice(drag.from, 1);
    fields.splice(to, 0, moved);
    change({ ...cat, fields });
    setDrag(null);
  };
  const run = (fn: () => Promise<{ error?: string; id?: string }>, then?: (id?: string) => void) =>
    startTransition(async () => {
      const r = await safeAction(fn);
      if (r.error) setStatus({ error: r.error });
      else then?.(r.id);
    });

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <p className="flex-1 text-sm text-muted">Each category&apos;s fields build its items&apos; names. Changes save by themselves.</p>
        <span className="text-xs text-muted">{status.error ? <span className="text-rose-600">{status.error}</span> : status.saving ? "Saving…" : status.saved ? "Saved" : ""}</span>
      </div>
      <div className="space-y-4">
          <div className="space-y-2">
            {CATEGORY_GROUPS.map((g) => {
              const inGroup = categories.filter((c) => groupOf((drafts[c.id] ?? c).group) === g.id);
              const isOpen = open.has(g.id);
              const picked = inGroup.find((c) => c.id === selected);
              return (
                <div key={g.id} className="rounded-xl border border-line bg-surface">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen((o) => (o.has(g.id) ? new Set([...o].filter((x) => x !== g.id)) : new Set([...o, g.id])))}
                    className="press flex min-h-11 w-full items-center gap-2 px-3 text-left active:scale-[0.98]"
                  >
                    <Chevron open={isOpen} small />
                    <span className="text-sm font-semibold">{g.label}</span>
                    <span className="text-xs text-subtle tabular-nums">{inGroup.length}</span>
                    {!isOpen && picked && <span className="ml-auto truncate text-xs font-semibold text-accent">{(drafts[picked.id] ?? picked).label}</span>}
                  </button>
                  {isOpen && (
                    <div className="flex flex-wrap gap-1.5 px-3 pb-3">
                      {inGroup.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelected(c.id)}
                          className={`press min-h-10 rounded-full border px-3.5 text-sm font-semibold ${c.id === selected ? "border-accent bg-accent text-white" : "border-line-strong bg-surface text-fg-2 hover:border-accent"}`}
                        >
                          {(drafts[c.id] ?? c).label}
                        </button>
                      ))}
                      {!inGroup.length && <span className="text-xs text-muted">No categories in this group.</span>}
                    </div>
                  )}
                </div>
              );
            })}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  () => addCategory(newName),
                  (id) => {
                    setNewName("");
                    if (id) setSelected(id);
                    // New categories land in Hardware & Assembly until their group is changed.
                    setOpen((o) => new Set([...o, DEFAULT_GROUP]));
                  },
                );
              }}
              className="flex gap-1"
            >
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New category" className="input min-h-10 w-36" />
              <button className="btn min-h-10" disabled={!newName.trim()}>
                Add
              </button>
            </form>
          </div>

          {cat && (
            <div className="panel space-y-4 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label>
                  <span className="label">Name</span>
                  <input value={cat.label} onChange={(e) => change({ ...cat, label: e.target.value })} className="input min-h-11" />
                </label>
                <label>
                  <span className="label">Ends the item name</span>
                  <input value={cat.noun} onChange={(e) => change({ ...cat, noun: e.target.value })} placeholder="e.g. Pulley" className="input min-h-11" />
                </label>
                <label>
                  <span className="label">Group</span>
                  <select value={cat.group} onChange={(e) => {
                      const group = e.target.value as InvCategory["group"];
                      setOpen((o) => new Set([...o, group]));
                      change({ ...cat, group });
                    }} className="input min-h-11">
                    {CATEGORY_GROUPS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div>
                  <span className="label">Place for new items</span>
                  <LocationPicker
                    locations={locations}
                    value={cat.defaultLocationId}
                    onChange={(id) => change({ ...cat, defaultLocationId: id })}
                    choices={cat.defaultLocationId ? [{ value: null, label: "Where most of its items are" }] : []}
                    className="input flex min-h-11 w-full items-center text-left active:scale-[0.98]"
                  >
                    {cat.defaultLocationId ? <PlaceTag place={locations.find((l) => l.id === cat.defaultLocationId)} places={locations} /> : <span className="text-muted">Where most of its items are</span>}
                  </LocationPicker>
                </div>
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <input type="checkbox" checked={cat.sheet} onChange={(e) => change({ ...cat, sheet: e.target.checked })} className="h-5 w-5" />
                  Allow fractions / pieces (¼ ⅓ ½ ⅔ ¾)
                </label>
              </div>

              <div className="space-y-2">
                <div className="text-[0.6875rem] font-semibold tracking-wide text-subtle uppercase">Fields</div>
                {cat.fields.map((f, i) => (
                  <div
                    key={f.id}
                    draggable={drag?.from === i && drag.armed}
                    onDragStart={(e) => (e.dataTransfer.effectAllowed = "move")}
                    onDragOver={(e) => {
                      if (!drag) return;
                      e.preventDefault();
                      if (drag.over !== i) setDrag({ ...drag, over: i });
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      dropField(i);
                    }}
                    onDragEnd={() => setDrag(null)}
                    className={`space-y-2 rounded-xl border bg-surface p-3 ${f.hidden ? "opacity-60" : ""} ${drag?.over === i && drag.from !== i ? "border-accent" : "border-line"} ${drag?.from === i && drag.over !== null ? "opacity-50" : ""}`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        onPointerDown={() => setDrag({ from: i, armed: true, over: null })}
                        onPointerUp={() => setDrag((d) => (d && d.over === null ? null : d))}
                        className="cursor-grab px-1 text-lg leading-none text-subtle select-none hover:text-fg active:cursor-grabbing"
                        title="Drag to reorder"
                        aria-hidden
                      >
                        ⠿
                      </span>
                      <input value={f.label} onChange={(e) => setField(i, { label: e.target.value })} aria-label="Field name" className="input min-h-10 w-40 flex-1 font-semibold" />
                      <select
                        value={f.list === "bores" ? BORE_KIND : f.kind}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === BORE_KIND) setField(i, withBoreList({ ...f, kind: "options", list: "bores", ownOptions: (f.options ?? []).filter((o) => !bores.includes(o)) }, bores));
                          // Off the list, an options field keeps every bore it offered as its own options.
                          else setField(i, { kind: v as CategoryField["kind"], list: undefined, ownOptions: undefined, options: v === "options" ? f.options : (f.ownOptions ?? f.options) });
                        }}
                        aria-label="Kind"
                        className="input min-h-10 w-auto"
                      >
                        {KINDS.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.label}
                          </option>
                        ))}
                        <option value={BORE_KIND}>Global Bore list</option>
                      </select>
                      <input
                        value={f.name ?? DEFAULT_NAME}
                        onChange={(e) => setField(i, { name: e.target.value })}
                        aria-label="In the name as"
                        title='How the value goes into the item name; {} is the value (" {}T" makes 36T). Spacing is kept as typed: a space before it separates it from the value before, "x{}" sticks to it (25x50x2). Empty leaves it out.'
                        className="input min-h-10 w-24 font-mono text-xs whitespace-pre"
                      />
                      <IconButton label="Move up" onClick={() => moveField(i, -1)} disabled={i === 0}>
                        ↑
                      </IconButton>
                      <IconButton label="Move down" onClick={() => moveField(i, 1)} disabled={i === cat.fields.length - 1}>
                        ↓
                      </IconButton>
                      <IconButton label={f.hidden ? "Show" : "Hide"} onClick={() => setField(i, { hidden: !f.hidden })}>
                        {f.hidden ? "Show" : "Hide"}
                      </IconButton>
                      <IconButton label="Delete field" disabled={used(f.id)} title={used(f.id) ? "Items use this field; hide it instead" : "Delete field"} onClick={() => change({ ...cat, fields: cat.fields.filter((_, j) => j !== i) })}>
                        ✕
                      </IconButton>
                    </div>
                    {i > 0 && cat.fields[0].kind === "options" && <WhenPicker field={f} types={cat.fields[0].options ?? []} onChange={(when) => setField(i, { when })} />}
                    {f.kind === "options" && f.list === "bores" && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {bores.map((b) => (
                          <span key={b} className="inline-flex min-h-9 items-center rounded-full border border-dashed border-line-strong px-3 text-xs font-semibold text-muted" title="From Settings → Bores">
                            {b}
                          </span>
                        ))}
                        {!bores.length && <span className="text-xs text-muted">The Bore list is empty (Settings → Bores).</span>}
                      </div>
                    )}
                    {f.kind === "options" && (
                      <OptionsEditor
                        options={f.list === "bores" ? (f.ownOptions ?? []) : (f.options ?? [])}
                        total={f.options?.length ?? 0}
                        placeholder={f.list === "bores" ? "Add extra bore ⏎" : undefined}
                        onChange={(options) => setField(i, f.list === "bores" ? withBoreList({ ...f, ownOptions: options.filter((o) => !bores.includes(o)) }, bores) : { options })}
                      />
                    )}
                    {f.kind === "material" && (
                      <div>
                        <div className="mb-1 text-xs text-muted">
                          {f.options?.length ? "Offers only the picked materials:" : "Offers every material on the Materials tab, or pick a few:"}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {[...new Set([...baseMaterials, ...(f.options ?? [])])].map((m) => {
                            const on = !!f.options?.includes(m);
                            return (
                              <button
                                key={m}
                                type="button"
                                onClick={() => setField(i, { materials: undefined, materialChoices: undefined, options: on ? f.options!.filter((x) => x !== m) : [...(f.options ?? []), m] })}
                                className={`press min-h-9 rounded-full border px-3 text-xs font-semibold active:scale-[0.98] ${on ? "border-accent bg-accent text-white" : "border-line-strong text-fg-2"}`}
                              >
                                {m}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  className="btn min-h-11"
                  onClick={() => {
                    let id = "field";
                    for (let n = 2; cat.fields.some((f) => f.id === id); n++) id = `field-${n}`;
                    change({ ...cat, fields: [...cat.fields, { id, label: "New field", kind: "text" }] });
                  }}
                >
                  + Add field
                </button>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                <button type="button" className="btn min-h-10" onClick={() => run(() => moveCategory(cat.id, -1))}>
                  ↑ Earlier in the list
                </button>
                <button type="button" className="btn min-h-10" onClick={() => run(() => moveCategory(cat.id, 1))}>
                  ↓ Later
                </button>
                <button
                  type="button"
                  className="btn ml-auto min-h-10 text-rose-700"
                  onClick={async () => {
                    if (!(await askConfirm({ title: `Delete the category "${cat.label}"?`, confirm: "Delete", danger: true }))) return;
                    run(() => deleteCategory(cat.id), () => setSelected(categories.find((c) => c.id !== cat.id)?.id ?? null));
                  }}
                >
                  Delete category
                </button>
              </div>
            </div>
          )}
      </div>
    </div>
  );
}

function IconButton({ label, title, onClick, disabled, children }: { label: string; title?: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={title ?? label} onClick={onClick} disabled={disabled} className="press min-h-10 min-w-10 rounded-lg border border-line px-2 text-sm text-fg-2 hover:bg-raised disabled:opacity-30">
      {children}
    </button>
  );
}

function OptionsEditor({ options, total, placeholder, onChange }: { options: string[]; total: number; placeholder?: string; onChange: (o: string[]) => void }) {
  const [text, setText] = useState("");
  const add = () => {
    const v = text.trim();
    if (v && !options.includes(v)) onChange([...options, v]);
    setText("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {options.map((o) => (
        <span key={o} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-line-strong bg-raised pr-1 pl-3 text-xs font-semibold">
          {o}
          <button type="button" onClick={() => onChange(options.filter((x) => x !== o))} className="press flex h-7 w-7 items-center justify-center rounded-full text-subtle hover:bg-line hover:text-rose-600" aria-label={`Remove ${o}`}>
            ✕
          </button>
        </span>
      ))}
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
        placeholder={placeholder ?? "Add option ⏎"}
        className="input min-h-9 w-32 text-xs"
      />
      <span className="text-[0.6875rem] text-subtle">{total > 6 ? "shown as a dropdown" : "shown as chips"}</span>
    </div>
  );
}


// Which sub-types (the first field's options) a later field is for; All types shows it always.
function WhenPicker({ field, types, onChange }: { field: CategoryField; types: string[]; onChange: (when: string | string[] | undefined) => void }) {
  const when = field.when == null ? [] : Array.isArray(field.when) ? field.when : [field.when];
  const value = when.length ? when.join(" | ") : "";
  const choices = [...new Set([...types, ...(when.length > 1 ? [value] : [])])];
  return (
    <label className="flex items-center gap-2 text-xs text-muted">
      Only for
      <select
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          onChange(!v ? undefined : v.includes(" | ") ? v.split(" | ") : v);
        }}
        aria-label="Only for type"
        className="input min-h-9 w-auto py-1 text-xs"
      >
        <option value="">All types</option>
        {choices.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
}
