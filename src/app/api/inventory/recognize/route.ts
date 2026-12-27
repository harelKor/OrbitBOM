import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { DENIED, hasCapability } from "@/lib/mode";
import { listCategories } from "@/lib/data/categories";
import { listFitTargets } from "@/lib/data/inventory";
import { getCategory } from "@/lib/inventory/categories";
import { cleanAnswer } from "@/lib/recognize/answer";
import { askGemini, askQuick, RecognizeError } from "@/lib/recognize/gemini";
import { readScanPhoto } from "@/lib/recognize/photo";

// Scan anything (plan/item-recognition.md): the phone sends one shrunk photo (and its own tooth
// count), Gemini says what it is, and the answer comes back in our categories' words. Only that,
// so the specs show in a few seconds (Harel, 2026-11-13: "instant results"); the photo search
// (/api/inventory/lens) and the store search (/api/inventory/search) run beside it from the phone.
// `quick`: Scan looking by itself while the camera is held still (Harel, 2026-12-27): only which of
// our items it could be (lib/recognize/quick.ts).
// A route handler, not a server action, so a slow answer doesn't hold up saving.
// A cap a day keeps a stuck phone from using up the team's free quota.

const DAILY_CAP = 300;
let day = "";
let used = 0;

export async function POST(req: Request) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  // Paid or capped services (Serper, Gemini): for members who can add to the shelf, like the
  // buttons that call it (audit 2026-11-25, INV-9).
  if (!(await hasCapability("work"))) return NextResponse.json({ error: DENIED.work }, { status: 403 });
  const today = new Date().toISOString().slice(0, 10);
  if (day !== today) {
    day = today;
    used = 0;
  }
  if (used >= DAILY_CAP) return NextResponse.json({ error: "That's enough scans for today. Type it instead." }, { status: 429 });

  const body = (await req.json().catch(() => null)) as { image?: unknown; teeth?: unknown; quick?: unknown } | null;
  const image = readScanPhoto(body?.image);
  if (!image) return NextResponse.json({ error: "Send one JPEG photo under 1.5 MB." }, { status: 400 });
  const teeth = typeof body?.teeth === "number" && body.teeth > 0 && body.teeth < 400 ? Math.round(body.teeth) : null;

  used++;
  const started = Date.now();
  try {
    const cats = await listCategories();
    if (body?.quick === true) {
      // Raw stock isn't held up to a camera: sheets and tubes all look alike.
      const items = (await listFitTargets()).filter((i) => !getCategory(cats, i.category)?.sheet);
      return NextResponse.json({ look: await askQuick(image, items, cats, teeth), ms: Date.now() - started });
    }
    const { answer, model } = await askGemini(image, cats);
    const result = cleanAnswer(answer, cats, { teeth });
    return NextResponse.json({ result, raw: answer, model, ms: { model: Date.now() - started } });
  } catch (e) {
    if (e instanceof RecognizeError) return NextResponse.json({ error: e.message }, { status: 502 });
    throw e;
  }
}
