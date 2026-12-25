import { headers } from "next/headers";
import { QRCodeDecoderErrorCorrectionLevel, QRCodeEncoder } from "@zxing/library";
import { PrintButton } from "@/components/ui/PrintButton";
import { MACHINES, areaOfMachine } from "@/config/machines";
import { requireProjectMember } from "@/lib/projectAccess";
import { originOf } from "@/lib/origin";

// A sticker per shop machine (2026-12-25): scanning it with the phone's camera opens Shop Fab at
// that machine, whatever the robot or season (/go/fab, app/go/[page]).
export default async function StickersPage({ params }: { params: Promise<{ robotId: string }> }) {
  await requireProjectMember((await params).robotId);
  const origin = originOf(await headers());
  const machines = MACHINES.filter((m) => !areaOfMachine(m.id));
  return (
    <div className="space-y-5 print:fixed print:inset-0 print:z-[999] print:overflow-visible print:bg-white print:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div>
          <h1 className="display text-3xl text-accent">Machine stickers</h1>
          <p className="mt-1 text-sm text-muted">Stick one on each machine. Scanning it with a phone opens that machine&apos;s jobs.</p>
        </div>
        <PrintButton />
      </div>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {machines.map((m) => (
          <li key={m.id} className="flex break-inside-avoid flex-col items-center gap-2 rounded-2xl border-2 border-black bg-white p-4 text-black">
            <Qr text={`${origin}/go/fab?machine=${m.id}`} label={m.name} />
            <span translate="no" className="text-center text-xl leading-tight font-bold">
              {m.name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Level M: still reads with a corner scratched or dusty.
function Qr({ text, label }: { text: string; label: string }) {
  const code = QRCodeEncoder.encode(text, QRCodeDecoderErrorCorrectionLevel.M).getMatrix();
  const size = code.getWidth();
  let d = "";
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (code.get(x, y) === 1) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return (
    <svg viewBox={`0 0 ${size + 8} ${size + 8}`} className="w-full max-w-52" shapeRendering="crispEdges" role="img" aria-label={label}>
      <path d={d} fill="#000" />
    </svg>
  );
}
