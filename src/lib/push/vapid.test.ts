import { createECDH } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("VAPID keys from one secret", () => {
  it("derives a P-256 pair, the same every time, that web-push accepts", async () => {
    const { deriveVapidKeys } = await import("./vapid");
    const a = deriveVapidKeys("secret one");
    expect(deriveVapidKeys("secret one")).toEqual(a);
    expect(deriveVapidKeys("secret two").publicKey).not.toBe(a.publicKey);
    const pub = Buffer.from(a.publicKey, "base64url");
    expect(pub.length).toBe(65); // uncompressed point
    expect(Buffer.from(a.privateKey, "base64url").length).toBe(32);
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(Buffer.from(a.privateKey, "base64url"));
    expect(ecdh.getPublicKey().equals(pub)).toBe(true);
    const { getVapidHeaders } = (await import("web-push")) as unknown as { getVapidHeaders: (aud: string, sub: string, pub: string, priv: string, enc: string) => { Authorization: string } };
    expect(getVapidHeaders("https://fcm.googleapis.com", "https://orbitparts.duckdns.org", a.publicKey, a.privateKey, "aes128gcm").Authorization).toMatch(/^vapid t=.+, k=/);
  });

  it("is off without the env var", async () => {
    vi.stubEnv("PUSH_VAPID_SECRET", "");
    const { vapidKeys } = await import("./vapid");
    expect(vapidKeys()).toBeNull();
    vi.stubEnv("PUSH_VAPID_SECRET", "x");
    expect(vapidKeys()?.publicKey).toBeTruthy();
    vi.unstubAllEnvs();
  });
});
