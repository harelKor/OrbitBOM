"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { setPartFace, updateGroup } from "@/app/(app)/groups/actions";
import { Dialog } from "@/components/Dialog";
import { Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { batchPrinters } from "@/config/machines";
import { BAMBU_PRINTERS, MARK_TWO } from "@/config/printPlates";
import type { PrintBatch } from "@/lib/fab/printBatch";
import { bambuProject } from "@/lib/print/bambu3mf";
import { baseMaterial, lay, makePlates, plateParts, type Laid, type Plate, type PlatePart } from "@/lib/print/plates";
import type { V3 } from "@/lib/print/side";
import { readStl, writeStl, type Tris } from "@/lib/print/stl";
import { safeAction } from "@/lib/safeAction";
import { zip } from "@/lib/zip";

const PartFaceViewer = dynamic(() => import("./PartFaceViewer").then((m) => m.PartFaceViewer), { ssr: false });

// A 3D Printing pack's ready plates (Harel, 2027-01-01): every part it still has to make, on its best side,
// laid out over as many plates as it takes. Bambu: one project file that opens in Bambu Studio with the
// pack's printer and the team's settings. Markforged: an STL per plate for Eiger. Worked out here, in the
// browser, from the parts' own STLs (kept after the first time, so no Onshape calls after it).
export type Loaded = { batch: PrintBatch; meshes: Map<string, Tris>; failed: { id: string; why: string }[] };

export function PlatesWindow({ groupId, name, onClose }: { groupId: string; name: string; onClose: () => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [read, setRead] = useState<[number, number]>([0, 0]);
  useEffect(() => {
    const stop = new AbortController();
    loadPack(groupId, stop.signal, (n, of) => setRead([n, of])).then(setData, (err) => stop.signal.aborted || setError(err instanceof Error ? err.message : "The pack couldn't be read."));
    return () => stop.abort();
  }, [groupId]);
  if (data) return <Plates groupId={groupId} name={name} data={data} onClose={onClose} />;
  return (
    <Dialog open onClose={onClose} sheet title={<Title name={name} />}>
      {error ? <p className="text-sm text-bad">{error}</p> : <p className="text-sm text-muted tabular-nums">{read[1] ? `Reading part ${Math.min(read[0] + 1, read[1])} of ${read[1]}…` : "Reading the parts…"}</p>}
    </Dialog>
  );
}

async function loadPack(groupId: string, signal: AbortSignal, step: (n: number, of: number) => void): Promise<Loaded> {
  const res = await fetch(`/api/groups/${groupId}/plates`, { signal });
  const batch = (await res.json().catch(() => ({}))) as PrintBatch & { error?: string };
  if (!res.ok) throw new Error(batch.error ?? `The pack couldn't be read (${res.status}).`);
  const out: Loaded = { batch, meshes: new Map(), failed: [] };
  const queue = [...batch.parts];
  let done = 0;
  step(0, queue.length);
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      try {
        const file = await fetch(`/api/parts/${p.id}/export?format=STL&fab=1`, { signal });
        if (!file.ok) throw new Error(file.headers.get("content-type")?.startsWith("text/plain") ? (await file.text()).trim() : `Its STL couldn't be read (${file.status})`);
        out.meshes.set(p.id, readStl(await file.arrayBuffer()));
      } catch (err) {
        if (signal.aborted) throw err;
        out.failed.push({ id: p.id, why: err instanceof Error ? err.message : "Its STL couldn't be read" });
      }
      step(++done, batch.parts.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return out;
}

const Title = ({ name }: { name: string }) => (
  <span>
    <span>Print plates</span> · <span translate="no">{name}</span>
  </span>
);

// `groupId` null: the sandbox (/dev/print-plates), where nothing saves.
export function Plates({ groupId, name, data, onClose }: { groupId: string | null; name: string; data: Loaded; onClose: () => void }) {
  const { batch, meshes, failed } = data;
  const markforged = batch.machine === "3d-markforged";
  const printers = batchPrinters(batch.machine);
  const [printerId, setPrinterId] = useState(batch.printer ?? "");
  const printer = BAMBU_PRINTERS[printerId] ?? null;
  const [downs, setDowns] = useState<Record<string, V3 | null>>(() => Object.fromEntries(batch.parts.map((p) => [p.id, p.down])));
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parts = useMemo<PlatePart[]>(() => batch.parts.flatMap((p) => (meshes.has(p.id) ? [{ ...p, mesh: meshes.get(p.id)!, down: downs[p.id] }] : [])), [batch, meshes, downs]);
  const ready = markforged || !!printer;
  // Worked out after the window is drawn: a big pack takes a few seconds.
  const [made, setMade] = useState<{ parts: PlatePart[]; printerId: string; laid: Laid[]; plates: Plate[]; left: { partId: string; why: string }[] } | null>(null);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      const laid: Laid[] = [];
      const unread: { partId: string; why: string }[] = [];
      for (const part of parts) {
        const l = laying(part, markforged);
        if (l) laid.push(l);
        else unread.push({ partId: part.id, why: "Its shape couldn't be laid flat" });
      }
      const r = makePlates(laid, markforged ? null : printer);
      setMade({ parts, printerId, laid, plates: r.plates, left: [...unread, ...r.left] });
    }, 30);
    return () => clearTimeout(t);
  }, [parts, printer, printerId, markforged, ready]);
  const current = made && made.parts === parts && made.printerId === printerId;

  const nameOf = (id: string) => batch.parts.find((p) => p.id === id)?.name ?? "";
  const left = [...failed.map((f) => ({ partId: f.id, why: f.why })), ...(made?.left ?? [])];
  const bed = printer?.bed ?? MARK_TWO;
  const colour = new Map(batch.parts.map((p, i) => [p.id, `hsl(${(205 + i * 137.5) % 360} 62% 58%)`]));
  const shown = open ? made?.laid.find((l) => l.part.id === open) : undefined;

  const pickPrinter = async (id: string) => {
    const was = printerId;
    setPrinterId(id);
    if (!groupId) return;
    const r = await safeAction(() => updateGroup(groupId, { printer: id }));
    if (r.error) {
      setPrinterId(was);
      toast(r.error, true);
    }
  };
  const turn = async (id: string, down: V3 | null) => {
    const was = downs[id];
    setDowns((d) => ({ ...d, [id]: down }));
    if (!groupId) return;
    const r = await safeAction(() => setPartFace(groupId, id, down));
    if (r.error) {
      setDowns((d) => ({ ...d, [id]: was }));
      toast(r.error, true);
    }
  };
  const project = async () => {
    if (!made || !printer) return;
    setBusy(true);
    try {
      const files: [string, Uint8Array][] = bambuProject(parts, made.plates, printer).map(([path, text]) => [path, new TextEncoder().encode(text)]);
      const packed = new Map<Uint8Array, Uint8Array>();
      for (const [, raw] of files) packed.set(raw, await deflate(raw));
      save(zip(files, (raw) => packed.get(raw)), `${fileName(`${name} ${printer.name}`)}.3mf`, "model/3mf");
    } catch {
      toast("The project file couldn't be made. Try again.", true);
    }
    setBusy(false);
  };
  const plateStl = (plate: Plate, i: number) =>
    save(writeStl(plate.copies.map((c) => ({ mesh: meshes.get(c.partId)!, m: c.m }))), `${fileName(`${name} plate ${i + 1}${plate.pulleys ? " pulleys" : ""}`)}.stl`, "model/stl");

  return (
    <Dialog
      open
      onClose={onClose}
      width="w-[min(64rem,calc(100vw-2rem))]"
      sheet
      title={<Title name={name} />}
      actions={
        !markforged &&
        made &&
        made.plates.length > 0 && (
          <button type="button" className="btn-primary min-h-9 gap-1.5 active:scale-[0.98]" disabled={!current || busy} onClick={() => void project()} title="Every plate in one project, with the printer, filament and settings. Opens in Bambu Studio">
            <Icon name="download" />
            <span>Bambu Studio file</span>
          </button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {printers.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Printer">
            {printers.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={p.id === printerId}
                onClick={() => p.id !== printerId && void pickPrinter(p.id)}
                className={`press min-h-9 rounded-full border px-3 text-xs font-semibold active:scale-[0.98] ${p.id === printerId ? "border-accent bg-accent text-white" : "border-line-strong hover:bg-raised"}`}
              >
                <span translate="no">{p.name}</span>
              </button>
            ))}
            {!printer && <span className="text-sm text-muted">Which printer?</span>}
          </div>
        )}
        {left.length > 0 && (
          <ul className="flex flex-col gap-1 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
            {left.map((l) => (
              <li key={`${l.partId}${l.why}`} className="flex flex-wrap gap-x-2">
                <span translate="no" dir="auto" className="font-semibold">{nameOf(l.partId)}</span>
                <span className="text-warn">{l.why}</span>
              </li>
            ))}
          </ul>
        )}
        {ready && !made && parts.length > 0 && <p className="text-sm text-muted">Laying out the plates…</p>}
        {!batch.parts.length && <p className="text-sm text-muted">Every part of this pack is made.</p>}
        {made && ready && (
          <div className={`flex flex-col gap-4 transition-opacity ${current ? "" : "pointer-events-none opacity-50"}`}>
            {made.plates.some((p) => p.material === "PA612") && <p className="text-sm text-warn">PA612: go over the plates with a mentor before printing.</p>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {made.plates.map((plate, i) => (
                <section key={i} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="min-w-0 truncate text-sm font-semibold tabular-nums">
                      <span>{`Plate ${i + 1}`}</span>
                      <span className="font-normal text-muted"> · <span translate="no">{plate.material}</span></span>
                    </h3>
                    {markforged && (
                      <button type="button" className="btn min-h-9 gap-1.5 text-xs font-semibold active:scale-[0.98]" onClick={() => plateStl(plate, i)}>
                        <Icon name="download" />
                        <span>STL</span>
                      </button>
                    )}
                  </div>
                  <Bed plate={plate} w={bed.w} d={bed.d} colour={colour} nameOf={nameOf} onPick={setOpen} />
                  {plate.pulleys && <p className="text-xs text-muted">Pulleys: in Eiger, take out the supports inside them.</p>}
                  <ul className="flex flex-col text-xs">
                    {plateParts(plate).map(({ partId, count }) => (
                      <li key={partId} className="flex min-w-0 items-center gap-2">
                        <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: colour.get(partId) }} />
                        <span translate="no" dir="auto" className="min-w-0 truncate">{nameOf(partId)}</span>
                        <span className="ml-auto shrink-0 text-muted tabular-nums">×{count}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            {made.laid.length > 0 && (
              <section className="flex flex-col gap-1">
                <h3 className="text-sm font-semibold">Which side is down</h3>
                <p className="text-xs text-muted">Picked for the least supports, not for strength. Turn a loaded part so its layers aren&apos;t pulled apart.</p>
                <ul className="divide-y divide-line">
                  {made.laid.map((l) => (
                    <li key={l.part.id}>
                      <button type="button" onClick={() => setOpen(l.part.id)} className="press flex min-h-10 w-full items-center gap-2 py-1 text-left text-sm hover:bg-raised">
                        <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">{l.part.name}</span>
                        {l.support && <Badge tone="warn">Supports</Badge>}
                        {l.part.high && <Badge tone="info">High infill</Badge>}
                        {!markforged && !baseMaterial(l.part.material) && <Badge tone="warn">No material: PLA</Badge>}
                        <span className="shrink-0 text-xs text-muted tabular-nums">{size(l)}</span>
                        <Icon name="turn" className="h-4 w-4 shrink-0 text-subtle" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
      {shown && (
        <Dialog
          open
          onClose={() => setOpen(null)}
          width="w-[min(30rem,calc(100vw-2rem))]"
          title={<span translate="no" dir="auto" className="truncate">{shown.part.name}</span>}
        >
          <div className="flex flex-col gap-3">
            <div className="h-[min(22rem,50dvh)] overflow-hidden rounded-lg border border-line bg-ink">
              <SideView laid={shown} busy={busy} onPick={(d) => void turn(shown.part.id, d)} />
            </div>
            <p className="text-xs text-muted">
              The <span className="font-semibold text-ok">green</span> side lies on the plate. Press another flat side to lay the part on it.
            </p>
            {downs[shown.part.id] && (
              <button type="button" className="btn min-h-10 self-end active:scale-[0.98]" onClick={() => void turn(shown.part.id, null)}>
                Automatic
              </button>
            )}
          </div>
        </Dialog>
      )}
    </Dialog>
  );
}

// A part is laid again only when its side changes: the tap on one part doesn't work out the others.
const kept = new WeakMap<Tris, Map<string, Laid | null>>();
function laying(part: PlatePart, markforged: boolean): Laid | null {
  const of = kept.get(part.mesh) ?? new Map<string, Laid | null>();
  kept.set(part.mesh, of);
  const key = `${markforged}|${part.down ?? ""}`;
  if (!of.has(key)) of.set(key, lay(part, markforged));
  const l = of.get(key)!;
  return l && { ...l, part, flat: { ...l.flat, quantity: part.quantity } };
}

const size = (l: Laid) => `${[l.flat.w, l.flat.h, l.height].map((n) => Math.round(n)).join(" × ")} mm`;

function SideView({ laid, busy, onPick }: { laid: Laid; busy: boolean; onPick: (d: V3) => void }) {
  const mesh = useMemo(() => ({ positions: laid.part.mesh.positions.map((x) => x / 1000), indices: laid.part.mesh.indices }), [laid.part.mesh]);
  return <PartFaceViewer mesh={mesh} down={laid.flat.down} busy={busy} onPick={onPick} />;
}

function Bed({ plate, w, d, colour, nameOf, onPick }: { plate: Plate; w: number; d: number; colour: Map<string, string>; nameOf: (id: string) => string; onPick: (id: string) => void }) {
  return (
    <svg viewBox={`-2 -2 ${w + 4} ${d + 4}`} className="block w-full rounded-lg border border-white/10 bg-[#07090E]">
      <rect width={w} height={d} rx={4} fill="#0D111A" stroke="rgba(56,189,248,0.35)" />
      {plate.copies.map((c) => (
        <path
          key={`${c.partId}#${c.copy}`}
          d={`${c.outline.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${(d - y).toFixed(1)}`).join("")}Z`}
          fill={colour.get(c.partId)}
          fillOpacity={0.55}
          stroke={colour.get(c.partId)}
          className="cursor-pointer hover:brightness-125"
          onClick={() => onPick(c.partId)}
        >
          <title>{nameOf(c.partId)}</title>
        </path>
      ))}
    </svg>
  );
}

const fileName = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, " ").trim();
const deflate = async (raw: Uint8Array) => new Uint8Array(await new Response(new Blob([raw as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
function save(bytes: Uint8Array, name: string, type: string) {
  const href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}
