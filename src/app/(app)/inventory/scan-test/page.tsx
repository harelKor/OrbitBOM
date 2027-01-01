import { LastScans } from "@/components/inventory/scan/LastScans";
import { ScanTest } from "@/components/inventory/scan/ScanTest";
import { requireMember } from "@/lib/auth";
import { listScans } from "@/lib/data/scans";
import { geminiConfigured } from "@/lib/recognize/gemini";

export const metadata = { title: "Scan test · OrbitParts" };

// How Scan does on real parts: every scan of the last while with what it offered and what was picked, and the older
// test of the tooth counter and the AI. Not linked from anywhere; open /inventory/scan-test.
export default async function ScanTestPage() {
  await requireMember();
  const { sums, rows } = await listScans();
  return (
    <div className="space-y-4">
      <h1 className="display text-3xl text-accent">Scan test</h1>
      <LastScans sums={sums} rows={rows} />
      <ScanTest configured={geminiConfigured()} />
    </div>
  );
}
