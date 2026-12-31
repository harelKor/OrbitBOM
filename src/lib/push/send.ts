import "server-only";
import { createHash } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { sendNotification } from "web-push";
import { db, schema } from "@/db";
import { kindsOf, type PushKind } from "@/config/push";
import { stripIsolates } from "@/lib/hebrew/translate";
import { isPushService } from "./subscriptions";
import { vapidKeys, vapidSubject } from "./vapid";

// Sending Web Push notifications (plan/web-push.md). Always called after the answer went out
// (afterResponse) or from the daily timer: a push service can take a second to answer.

// What a notification says. `url`: the page a tap opens (our own path). `tag`: a newer
// notification with the same tag replaces the older one on the device instead of piling up.
// `image`: a picture the notification shows (a QA fail's photo), a signed link good for at least six hours.
export type PushMessage = { title: string; body: string; url: string; tag: string; image?: string };

// Who gets it: every member whose choices include `kind` (optionally only those in `to`), except
// the member who caused it; or one member's devices whatever their choices (Profile's test).
export type PushTarget = { kind: PushKind; to?: string[]; except?: string | null } | { member: string };

export type PushResult = { sent: number; gone: number; failed: number };

const { pushSubscriptions, members } = schema;
const DAY_S = 24 * 60 * 60;
const AT_ONCE = 10;

// Hebrew mode is per device: a device that turned notifications on in Hebrew gets them in Hebrew
// where the word list (config/hebrew.ts) knows the sentence. Loaded only when one does.
let hebrew: Promise<(s: string) => string | null> | null = null;
const hebrewTranslator = () =>
  (hebrew ??= Promise.all([import("@/config/hebrew"), import("@/lib/hebrew/translate")]).then(([list, t]) => t.createTranslator(list.HEBREW)));

async function inLang(msg: PushMessage, lang: string) {
  if (lang !== "he") return { ...msg, dir: "ltr" as const };
  const t = await hebrewTranslator();
  const say = (s: string) => stripIsolates(t(s) ?? s);
  // A body whose every line is a sentence of its own (a line per machine); anything else is one text.
  const lines = msg.body.split("\n");
  const body = lines.every((l) => t(l)) ? lines.map(say).join("\n") : say(msg.body);
  return { ...msg, title: say(msg.title), body, dir: "auto" as const };
}

export async function sendPush(target: PushTarget, msg: PushMessage): Promise<PushResult> {
  const result: PushResult = { sent: 0, gone: 0, failed: 0 };
  const keys = vapidKeys();
  if (!keys) return result;
  const subs = await db
    .select({
      id: pushSubscriptions.id,
      memberId: pushSubscriptions.memberId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
      lang: pushSubscriptions.lang,
      isAdmin: members.isAdmin,
      team: members.team,
      isMentor: members.isMentor,
      systemId: members.systemId,
      machines: members.machines,
      pushChoices: members.pushChoices,
      pushKinds: members.pushKinds,
    })
    .from(pushSubscriptions)
    .innerJoin(members, eq(members.id, pushSubscriptions.memberId))
    .where("member" in target ? eq(pushSubscriptions.memberId, target.member) : target.to ? inArray(pushSubscriptions.memberId, target.to) : undefined);
  const chosen = "member" in target ? subs : subs.filter((s) => s.memberId !== target.except && kindsOf(s).includes(target.kind));
  if (!chosen.length) return result;

  const options = {
    vapidDetails: { subject: vapidSubject(), publicKey: keys.publicKey, privateKey: keys.privateKey },
    TTL: DAY_S, // a phone that's off for a day doesn't get yesterday's news
    urgency: "normal" as const,
    timeout: 10_000, // one that accepts and never answers mustn't hold up the rest
    // The push service keeps only the newest waiting message per topic (≤ 32 URL-safe characters).
    topic: createHash("sha256").update(msg.tag).digest("base64url").slice(0, 32),
  };
  const sentIds: string[] = [];
  const goneIds: string[] = [];
  for (let i = 0; i < chosen.length; i += AT_ONCE) {
    await Promise.all(
      chosen.slice(i, i + AT_ONCE).map(async (s) => {
        // One saved before only push services were taken.
        if (!isPushService(s.endpoint)) return void result.failed++;
        const payload = JSON.stringify(await inLang({ ...msg, body: msg.body.slice(0, 300) }, s.lang));
        try {
          await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, options);
          sentIds.push(s.id);
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          // The device unsubscribed, or the browser dropped it: it will never take another one.
          if (status === 404 || status === 410) goneIds.push(s.id);
          else {
            result.failed++;
            console.error("push failed", status ?? "", err instanceof Error ? err.message : err);
          }
        }
      }),
    );
  }
  if (goneIds.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, goneIds));
  if (sentIds.length) await db.update(pushSubscriptions).set({ lastSentAt: new Date() }).where(inArray(pushSubscriptions.id, sentIds));
  result.sent = sentIds.length;
  result.gone = goneIds.length;
  return result;
}
