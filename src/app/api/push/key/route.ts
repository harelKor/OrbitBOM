import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { vapidKeys } from "@/lib/push/vapid";

// The server's VAPID public key for the browser's pushManager.subscribe (plan/web-push.md): served
// here, not baked in as NEXT_PUBLIC_, so the key lives only on the server. null: not set up.
export async function GET() {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return NextResponse.json({ key: vapidKeys()?.publicKey ?? null });
}
