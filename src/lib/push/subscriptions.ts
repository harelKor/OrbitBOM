import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/db";

// A device's Web Push subscription (plan/web-push.md), as the browser's PushSubscription.toJSON()
// gives it, checked before it is kept.
export type SubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

// The browsers' own push services: Chrome, Edge on Android, Samsung and Brave (Google), Firefox,
// Safari, Edge on Windows. The server posts to these addresses, so nothing else is taken.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|android\.googleapis\.com|[\w-]+\.google\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*notify\.windows\.com)$/;
export function isPushService(endpoint: string): boolean {
  const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
  return !!url && url.protocol === "https:" && !url.port && PUSH_HOSTS.test(url.hostname);
}
// A member's devices: the newest ones; an older one turns notifications on again to come back.
export const MAX_DEVICES = 10;

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export function parseSubscription(value: unknown): SubscriptionInput | null {
  const v = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  if (!v || typeof v.endpoint !== "string" || v.endpoint.length > 2000) return null;
  if (!isPushService(v.endpoint)) {
    console.warn("push subscription refused, host:", URL.canParse(v.endpoint) ? new URL(v.endpoint).hostname : "not an address");
    return null;
  }
  const { p256dh, auth } = v.keys ?? {};
  if (typeof p256dh !== "string" || typeof auth !== "string" || p256dh.length > 200 || auth.length > 100 || !B64URL.test(p256dh) || !B64URL.test(auth)) return null;
  return { endpoint: v.endpoint, keys: { p256dh, auth } };
}

// Keeps the device for the member. A device that changed hands (a shared shop phone) moves to
// whoever turned notifications on last. `replaces`: the endpoint the browser dropped for this one.
export async function saveSubscription(memberId: string, sub: SubscriptionInput, opts: { lang?: string; userAgent?: string | null; replaces?: string | null } = {}) {
  const { pushSubscriptions } = schema;
  const userAgent = opts.userAgent?.slice(0, 300) ?? null;
  await db.transaction(async (tx) => {
    let lang = opts.lang === "he" || opts.lang === "en" ? opts.lang : "en";
    if (opts.replaces && opts.replaces !== sub.endpoint) {
      const [old] = await tx
        .delete(pushSubscriptions)
        .where(and(eq(pushSubscriptions.endpoint, opts.replaces), eq(pushSubscriptions.memberId, memberId)))
        .returning({ lang: pushSubscriptions.lang });
      // The service worker doesn't know the page's language: the replaced device's carries over.
      if (old && !opts.lang) lang = old.lang;
    }
    await tx
      .insert(pushSubscriptions)
      .values({ memberId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, lang, userAgent })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { memberId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, lang, userAgent } });
    const others = await tx
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.memberId, memberId), ne(pushSubscriptions.endpoint, sub.endpoint)))
      .orderBy(desc(pushSubscriptions.createdAt));
    const over = others.slice(MAX_DEVICES - 1).map((o) => o.id);
    if (over.length) await tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, over));
  });
}

// The member's device turned notifications off (only their own row).
export async function removeSubscription(memberId: string, endpoint: string) {
  const { pushSubscriptions } = schema;
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.memberId, memberId)));
}
