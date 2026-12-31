// Every scan is sent to be kept (lib/scan/record.ts), and what's pressed for it after that. In the background: nothing
// waits for it, and with no connection it's simply not kept.
import type { NewScan, ScanPicked } from "@/lib/scan/record";

export type KeptScan = { picked: (p: ScanPicked) => void };

const send = (method: string, body: object) => fetch("/api/scans", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);

export function keepScan(scan: NewScan): KeptScan {
  const id = send("POST", scan).then(async (r) => (r?.ok ? (((await r.json().catch(() => null)) as { id?: string } | null)?.id ?? null) : null));
  return { picked: (picked) => void id.then((i) => (i ? send("PATCH", { id: i, picked }) : null)) };
}
