import { LocalTime } from "@/components/ui/LocalTime";
import type { ScanRow } from "@/lib/data/scans";
import type { ScanSum, ScanWay } from "@/lib/scan/record";

// How often Scan is right, and the last scans one by one (lib/data/scans.ts): what it read, what it offered and what
// was picked. A wrong one is worth looking at with its photo.
const WAYS: Record<ScanWay, string> = { mat: "On the mat", teeth: "Teeth counted", ai: "AI", web: "Capture" };

export function LastScans({ sums, rows }: { sums: ScanSum[]; rows: ScanRow[] }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Last scans</h2>
      {!rows.length && <p className="text-sm text-muted">No scans yet.</p>}
      {sums.length > 0 && (
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-left text-muted">
              <tr>
                {["How", "Scans", "Picked", "Right first", "In the first 3", "None of these"].map((h) => (
                  <th key={h} className="px-3 py-2 font-semibold whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sums.map((s) => (
                <tr key={s.way} className="border-t border-line">
                  <td className="px-3 py-2 font-semibold whitespace-nowrap">{WAYS[s.way]}</td>
                  <td className="px-3 py-2">{s.scans}</td>
                  <td className="px-3 py-2">{s.picked}</td>
                  <td className="px-3 py-2">{s.first}</td>
                  <td className="px-3 py-2">{s.three}</td>
                  <td className="px-3 py-2">{s.none}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ul className="grid gap-2 sm:grid-cols-2">
        {rows.map((r) => (
          <li key={r.id} className="panel flex gap-3 p-2 text-sm">
            {/* eslint-disable-next-line @next/next/no-img-element -- a signed link of our own storage */}
            {r.photoUrl && <img src={r.photoUrl} alt="" loading="lazy" className="h-20 w-28 shrink-0 rounded-lg object-cover" />}
            <div className="min-w-0 space-y-0.5">
              <p className="text-muted">
                <span>{WAYS[r.way]}</span> · <LocalTime at={r.at.toISOString()} />
                {r.by && <span translate="no"> · {r.by}</span>}
              </p>
              <p translate="no" className="tabular-nums">{readOf(r)}</p>
              <p translate="no" dir="auto" className="text-muted">{r.offered.join(" · ") || "—"}</p>
              {r.picked ? (
                <p translate="no" dir="auto" className={`font-semibold ${r.picked === r.offered[0] ? "text-ok" : "text-warn"}`}>{r.picked}</p>
              ) : (
                r.none && <p className="font-semibold text-bad">None of these</p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const readOf = ({ read: r }: ScanRow) =>
  [r.size && `${r.size.join(" × ")} mm`, r.hole && `⌀${r.hole}`, r.loop && `loop ${r.loop} mm`, r.screw && `screw ${r.screw.shank} × ${r.screw.long}`, r.teeth && `${r.teeth}T`, r.text, r.ms && `${(r.ms / 1000).toFixed(1)} s`].filter(Boolean).join(" · ");
