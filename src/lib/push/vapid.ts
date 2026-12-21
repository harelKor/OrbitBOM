import "server-only";
import { createECDH, createHash } from "node:crypto";

// The server's VAPID key pair (plan/web-push.md). It is derived from one random env var,
// PUSH_VAPID_SECRET, so the server needs a single `set-env PUSH_VAPID_SECRET --generate` and
// nothing goes into GitHub: the P-256 private key is the secret's SHA-256 (a valid key for all but
// a 2^-32 share of secrets), the public key is computed from it. The browser gets the public key
// from GET /api/push/key. Changing the secret makes every device turn notifications on again.
export type VapidKeys = { publicKey: string; privateKey: string };

export function deriveVapidKeys(secret: string): VapidKeys {
  const d = createHash("sha256").update(`orbitparts-vapid\0${secret}`).digest();
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(d);
  return { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: d.toString("base64url") };
}

let kept: { secret: string; keys: VapidKeys } | null = null;

// null when the server has no secret: notifications aren't set up there (local dev, tests).
export function vapidKeys(): VapidKeys | null {
  const secret = process.env.PUSH_VAPID_SECRET?.trim();
  if (!secret) return null;
  if (kept?.secret !== secret) kept = { secret, keys: deriveVapidKeys(secret) };
  return kept.keys;
}

// The VAPID contact the push services may write to about our traffic: an https address or mailto.
export const vapidSubject = () => process.env.PUSH_SUBJECT?.trim() || "https://orbitparts.duckdns.org";
