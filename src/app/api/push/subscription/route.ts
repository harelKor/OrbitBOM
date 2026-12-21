import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { parseSubscription, removeSubscription, saveSubscription } from "@/lib/push/subscriptions";

// A device turning Web Push on or off (Profile → Notifications), and the service worker handing
// over a new subscription when the browser replaced the old one (pushsubscriptionchange).
// POST { subscription, lang, replaces? } · DELETE { endpoint }.
export async function POST(request: Request) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { subscription?: unknown; lang?: unknown; replaces?: unknown } | null;
  const sub = parseSubscription(body?.subscription);
  if (!sub) return NextResponse.json({ error: "That isn't a push subscription." }, { status: 400 });
  await saveSubscription(member.id, sub, {
    lang: typeof body?.lang === "string" ? body.lang : undefined,
    userAgent: request.headers.get("user-agent"),
    replaces: typeof body?.replaces === "string" ? body.replaces : null,
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== "string") return NextResponse.json({ error: "Which device?" }, { status: 400 });
  await removeSubscription(member.id, body.endpoint);
  return NextResponse.json({ ok: true });
}
