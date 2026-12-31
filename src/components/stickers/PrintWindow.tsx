"use client";

import { useEffect, useState, useTransition } from "react";
import { makeStickers, stickersPrinted } from "@/app/(app)/sticker-actions";
import { updateFabVersion } from "@/app/(app)/versions-actions";
import { Dialog } from "@/components/Dialog";
import { useCan } from "@/components/shell/ModeContext";
import { Checkbox } from "@/components/ui/Checkbox";
import { Notice } from "@/components/ui/Notice";
import { Segmented } from "@/components/ui/Segmented";
import { Stepper } from "@/components/ui/Stepper";
import { toast } from "@/components/ui/Toaster";
import { useStoredChoice } from "@/components/ui/useStoredChoice";
import { loadPrinter, PRINTERS, type PrinterKind } from "@/lib/labelPrinters";
import { read } from "@/lib/reads";
import { useHelpTopic } from "@/components/tutorials/helpTopic";
import { safeAction } from "@/lib/safeAction";
import type { StickerContent } from "@/lib/stickers/layout";
import type { StickerDraft } from "@/lib/stickers/stickers";
import { ensurePrinter, loadDraw, printError, printSticker, useCanPrintHere, usePrinter } from "./printers";
import type { PrintRequest } from "./StickerHost";
import { StickerPreview } from "./StickerPreview";

const KINDS = ["b1", "p15"] as const;
const MAX_COPIES = 99;

// Prints the stickers of a part, a batch's parts or an item: the sticker dot for dot, the printer
// (remembered with its label size) and how many.
export function PrintWindow({ request, onClose }: { request: PrintRequest; onClose: () => void }) {
  useHelpTopic("stickers");
  const canWork = useCan("work");
  const canPrint = useCanPrintHere();
  const [drafts, setDrafts] = useState<StickerDraft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [at, setAt] = useState(0);
  const [kind, setKind] = useStoredChoice<PrinterKind>("orbit:sticker-printer", KINDS, "b1");
  const sizes = PRINTERS[kind].sizes;
  const [sizeId, setSizeId] = useStoredChoice(`orbit:sticker-size-${kind}`, sizes.map((s) => s.id), sizes[0].id);
  const size = sizes.find((s) => s.id === sizeId)!;
  // Off: a plain label. Remembered like the printer (Harel, 2026-12-25).
  const [qrMode, setQrMode] = useStoredChoice("orbit:sticker-qr", ["on", "off"] as const, "on");
  const qr = qrMode === "on";
  // One for the bag by default; "one each" is a sticker on every piece.
  const [each, setEach] = useState(false);
  const [times, setTimes] = useState(1);
  const [doing, setDoing] = useState<string | null>(null);
  const [updating, startUpdate] = useTransition();
  const printer = usePrinter(kind);
  const ids = request.ids.join(",");

  useEffect(() => {
    let live = true;
    read("stickerDrafts", request.kind, ids).then(
      (d) => live && setDrafts(d),
      () => live && setError("Couldn't load the stickers. Check the connection and try again."),
    );
    return () => {
      live = false;
    };
  }, [request.kind, ids, reload]);
  // Loaded before the tap: the browser's list of devices opens only straight from one.
  useEffect(() => {
    void loadPrinter(kind);
    void loadDraw();
  }, [kind]);

  const copiesOf = (c: StickerContent) => Math.min(MAX_COPIES, times * (each && c.kind === "part" ? Math.max(1, c.quantity) : 1));
  const total = drafts?.reduce((n, d) => n + copiesOf(d.content), 0) ?? 0;
  const shown = drafts?.[Math.min(at, drafts.length - 1)];
  const changed = drafts?.filter((d) => d.changed) ?? [];
  const busy = doing !== null;

  // The stickers with their codes, made now and not when the window opened. With no QR code on it a
  // sticker needs none, and nothing is kept about it.
  const made = async (): Promise<{ content: StickerContent; copies: number }[] | null> => {
    if (!qr) return (await read("stickerDrafts", request.kind, ids)).map((d) => ({ content: d.content, copies: copiesOf(d.content) }));
    const r = await safeAction(() => makeStickers(request.kind, request.ids));
    if (r.error || !r.stickers) {
      setError(r.error ?? "Not saved. Check the connection and try again.");
      return null;
    }
    return r.stickers.map((s) => ({ content: s.content, copies: copiesOf(s.content) }));
  };
  const run = async (job: () => Promise<string | null>) => {
    setError(null);
    try {
      const said = await job();
      if (said) {
        toast(said);
        onClose();
      }
    } catch (err) {
      setError(printError(err));
    }
    setDoing(null);
  };
  const save = async (list: { content: StickerContent; copies: number }[]) => {
    await safeAction(() => stickersPrinted(list.map((s) => ({ code: s.content.code, copies: s.copies }))));
  };

  const print = () =>
    run(async () => {
      setDoing("Connecting…");
      const p = await ensurePrinter(kind); // first: it has to follow the tap
      if (!p) return null;
      const list = await made();
      if (!list) return null;
      const out: typeof list = [];
      try {
        for (const s of list) {
          setDoing(list.length > 1 ? `Printing ${out.length + 1} of ${list.length}…` : "Printing…");
          await printSticker(p, s.content, s.copies, size, qr);
          out.push(s);
        }
      } finally {
        if (qr && out.length) await save(out);
      }
      return total === 1 ? "Sticker printed." : `${total} stickers printed.`;
    });
  const update = (partId: string) =>
    startUpdate(async () => {
      const r = await safeAction(() => updateFabVersion(partId, "bom"));
      if (r.error) setError(r.error);
      else if (r.ask) setError("Pieces of this part are made at the old shape. Press Update in Shop Fab in its part window and say if they are still good.");
      setReload((n) => n + 1);
    });

  return (
    <Dialog open onClose={onClose} title={request.ids.length > 1 ? "Stickers" : "Sticker"} compact sheet>
      {!drafts && !error && <p className="py-8 text-center text-sm text-muted">Loading…</p>}
      {drafts?.length === 0 && <p className="py-6 text-center text-sm text-muted">Nothing to print: only released parts get a sticker.</p>}
      {error && <Notice tone="error" className="mb-3">{error}</Notice>}
      {drafts && shown && (
        <div className="space-y-4">
          <div className="rounded-lg bg-raised p-4">
            <StickerPreview content={shown.content} kind={kind} size={size} qr={qr} />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <Checkbox checked={qr} onChange={(on) => !busy && setQrMode(on ? "on" : "off")}>
                QR code
              </Checkbox>
              {drafts.length > 1 && (
                <div className="flex items-center gap-3 text-sm text-muted tabular-nums">
                  <button type="button" className="btn h-8 active:scale-[0.98] pointer-coarse:h-10" disabled={at === 0} onClick={() => setAt(at - 1)} aria-label="Previous sticker">‹</button>
                  {Math.min(at, drafts.length - 1) + 1} / {drafts.length}
                  <button type="button" className="btn h-8 active:scale-[0.98] pointer-coarse:h-10" disabled={at >= drafts.length - 1} onClick={() => setAt(at + 1)} aria-label="Next sticker">›</button>
                </div>
              )}
            </div>
          </div>

          {changed.length > 0 && (
            <Notice tone="warning">
              <p className="font-semibold">Changed since it was released</p>
              <p>The sticker says what was made. If the pieces are made to the newest version, update Shop Fab first.</p>
              <ul className="mt-2 space-y-1.5">
                {changed.map((d) => (
                  <li key={d.key} className="flex items-center justify-between gap-2">
                    <span translate="no" dir="auto" className="min-w-0 truncate">{d.content.name}</span>
                    <button type="button" className="btn h-8 shrink-0 text-xs active:scale-[0.98] pointer-coarse:h-10" disabled={!canWork || updating || busy} onClick={() => update(d.key)}>Update in Shop Fab</button>
                  </li>
                ))}
              </ul>
            </Notice>
          )}

          <Segmented label="Printer" options={[{ value: "b1", label: PRINTERS.b1.name }, { value: "p15", label: PRINTERS.p15.name }]} value={kind} onChange={(k) => !busy && setKind(k)} />
          <div className="grid grid-cols-2 items-end gap-3">
            <label className="block">
              <span className="label">Label size</span>
              <select className="input" value={size.id} onChange={(e) => setSizeId(e.target.value)}>
                {sizes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
            <div>
              <span className="label">Copies</span>
              <Stepper quiet canLess={times > 1} lessLabel="One copy less" moreLabel="One copy more" onStep={(d) => setTimes((n) => Math.min(MAX_COPIES, Math.max(1, n + d)))}>
                <span className="w-9 text-center font-semibold tabular-nums">{times}</span>
              </Stepper>
            </div>
          </div>
          {request.kind === "part" && (
            <Segmented label="How many" options={[{ value: "bag", label: "One for the bag" }, { value: "each", label: "One on each piece" }]} value={each ? "each" : "bag"} onChange={(v) => setEach(v === "each")} />
          )}

          {!canPrint && <Notice tone="info">This browser can&apos;t reach a label printer (no iPhone can). Open this page in Chrome or Edge on a computer, or in Chrome on Android.</Notice>}

          {canPrint && (
            <button type="button" className="btn-primary min-h-10 active:scale-[0.98]" disabled={busy || !canWork || updating} onClick={() => void print()}>{doing ?? (printer ? `Print (${total})` : `Connect and print (${total})`)}</button>
          )}
        </div>
      )}
    </Dialog>
  );
}
