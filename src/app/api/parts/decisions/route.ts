import { approveParts, rejectParts } from "@/app/(app)/robots/[robotId]/review/actions";
import { checkCapability } from "@/lib/mode";

// The Approve deck's last decisions when its page goes away (reload, tab closed): a server action's
// request is dropped with the page, this one is sent with `keepalive` and still arrives. The
// actions check the member and the ids themselves.
export async function POST(request: Request) {
  const denied = (await checkCapability("review")).error;
  if (denied) return Response.json({ error: denied }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { approve?: unknown; reject?: unknown } | null;
  const ids = (x: unknown) => (Array.isArray(x) ? x.filter((id): id is string => typeof id === "string") : []);
  const [approve, reject] = [ids(body?.approve), ids(body?.reject)];
  const error = (approve.length ? (await approveParts(approve)).error : undefined) ?? (reject.length ? (await rejectParts(reject)).error : undefined);
  return Response.json({ error }, { status: error ? 400 : 200 });
}
