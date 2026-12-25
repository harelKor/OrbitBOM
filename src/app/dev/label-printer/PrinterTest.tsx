"use client";

import { useEffect, useState } from "react";
import { Notice } from "@/components/ui/Notice";
import { Segmented } from "@/components/ui/Segmented";
import { disconnectPrinter, ensurePrinter, loadDraw, printError, useCanPrintHere, usePrinter } from "@/components/stickers/printers";
import { StickerPreview } from "@/components/stickers/StickerPreview";
import { loadPrinter, PRINTER_KINDS, PRINTERS, stickerDots, type LabelSize, type PrinterKind } from "@/lib/labelPrinters";
import type { StickerContent } from "@/lib/stickers/layout";

const SAMPLES: Record<string, StickerContent> = {
  Part: { kind: "part", code: "TESTTEST", name: "1690-27-311-01A Left plate", version: "V70", quantity: 4, place: "300 Intake, Robot A" },
  "Long name": { kind: "part", code: "TESTTEST", name: "1690-27-311-12B Upper roller mounting plate, motor side", version: "V170", quantity: 128, place: "300 Intake, Robot A" },
  Item: { kind: "item", code: "TESTTEST", name: "WCP Spur Gear 36T", spec: "20 DP · 1/2 Hex", category: "Gears" },
};
const SHOW = [...Object.keys(SAMPLES), "Border"];

export function PrinterTest() {
  const [kind, setKind] = useState<PrinterKind>("b1");
  const [sizeId, setSizeId] = useState("50x30");
  const [show, setShow] = useState("Part");
  const [density, setDensity] = useState<number>(PRINTERS.b1.densities.usual);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<{ text: string; bad?: boolean }[]>([]);
  const [border, setBorder] = useState<Awaited<ReturnType<typeof loadDraw>>["borderBitmap"] | null>(null);
  const printer = usePrinter(kind);
  const canPrint = useCanPrintHere();
  const info = PRINTERS[kind];
  const size: LabelSize = info.sizes.find((s) => s.id === sizeId) ?? info.sizes[0];
  const say = (text: string, bad = false) => setLog((l) => [...l, { text: `${new Date().toLocaleTimeString()}  ${text}`, bad }]);

  useEffect(() => {
    void loadPrinter(kind);
    void loadDraw().then((d) => setBorder(() => d.borderBitmap));
  }, [kind]);

  const run = async (what: string, job: () => Promise<unknown>) => {
    setBusy(true);
    const started = performance.now();
    try {
      await job();
      say(`${what}: done in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    } catch (err) {
      say(`${what}: ${printError(err)}`, true);
    }
    setBusy(false);
  };
  const connect = () =>
    run("Connect", async () => {
      const p = await ensurePrinter(kind);
      say(p ? `Answered: ${p.info.model}, battery ${p.info.battery ?? "?"}%, ${p.info.details.join(", ")}` : "No printer picked", !p);
    });
  const print = (copies: number) =>
    run(`Print ${copies}`, async () => {
      const p = await ensurePrinter(kind);
      if (!p) return say("No printer picked", true);
      const { stickerBitmap, borderBitmap } = await loadDraw();
      const { w, h } = stickerDots(kind, size);
      await p.print(show === "Border" ? borderBitmap(w, h) : stickerBitmap(SAMPLES[show], w, h), { copies, size, density });
    });

  return (
    <main className="mx-auto w-full max-w-xl space-y-4 p-4">
      <h1 className="display text-3xl text-accent">Label printer test</h1>
      {!canPrint && <Notice tone="warning">This browser has no Bluetooth printing. Open this page in Chrome or Edge.</Notice>}
      <Segmented label="Printer" options={PRINTER_KINDS.map((k) => ({ value: k, label: PRINTERS[k].name }))} value={kind} onChange={(k) => { setKind(k); setSizeId(PRINTERS[k].sizes[0].id); setDensity(PRINTERS[k].densities.usual); }} />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className="label">Label size</span>
          <select className="input" value={size.id} onChange={(e) => setSizeId(e.target.value)}>{info.sizes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
        </label>
        <label className="block"><span className="label">What to print</span>
          <select className="input" value={show} onChange={(e) => setShow(e.target.value)}>{SHOW.map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <label className="block"><span className="label">Darkness ({info.densities.usual} is usual)</span>
          <select className="input" value={density} onChange={(e) => setDensity(Number(e.target.value))}>{Array.from({ length: info.densities.max }, (_, i) => i + 1).map((d) => <option key={d}>{d}</option>)}</select>
        </label>
      </div>
      <div className="rounded-lg bg-raised p-5">
        {show === "Border" ? border && <StickerPreview kind={kind} size={size} draw={border} /> : <StickerPreview kind={kind} size={size} content={SAMPLES[show]} />}
      </div>
      <div className="flex flex-wrap gap-2">
        {printer ? <button className="btn" disabled={busy} onClick={() => void disconnectPrinter(kind)}>Disconnect {printer.info.model}</button> : <button className="btn-primary" disabled={busy} onClick={() => void connect()}>Connect</button>}
        <button className="btn-primary" disabled={busy} onClick={() => void print(1)}>Print 1</button>
        <button className="btn" disabled={busy} onClick={() => void print(2)}>Print 2 in a row</button>
      </div>
      <ol className="space-y-1 font-mono text-xs">{log.map((l, i) => <li key={i} className={l.bad ? "text-red-600" : "text-fg-2"}>{l.text}</li>)}</ol>
      <div className="text-sm text-muted">
        <p className="font-semibold text-fg">What to look at</p>
        <ol className="ml-5 list-decimal space-y-1">
          <li>Border: are all four sides on the label? Which side is cut, and by how much?</li>
          <li>Print 2 in a row: does the second one sit in the same place?</li>
          <li>Part: is it the right way up, and are the code&apos;s squares sharp? Scan it with an iPhone and an Android. It opens an address ending in TESTTEST, which has no page yet; opening it is enough.</li>
        </ol>
      </div>
    </main>
  );
}
