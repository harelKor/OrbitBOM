import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { PANEL_COOKIE_PATHS } from "@/lib/panelScope";

// The sign-in of the panel inside Onshape (plan/panel-signin.md). Browsers don't send the Supabase
// cookie to an iframe on another site, so the panel keeps its own signed cookie, partitioned to
// Onshape (CHIPS), sent only to the panel's own paths and accepted only there (`getMember`).
export const PANEL_COOKIE = "orbit_panel_session";
// The cookie before 2026-12-21 (path /, no epoch): never read, deleted at panel sign-in / sign-out.
export const LEGACY_PANEL_COOKIE = "orbit_panel";
export const PANEL_MAX_AGE = 60 * 60 * 24 * 60; // 60 days
// How long a sign-in code waits to be typed on /onshape/connect.
export const PANEL_CODE_LIFETIME_MS = 10 * 60_000;

// Derived from ONSHAPE_TOKEN_KEY so the panel needs no extra setting on the server.
function key(purpose: string): Buffer | null {
  const secret = process.env.ONSHAPE_TOKEN_KEY?.trim() ?? "";
  if (secret.length < 32) return null;
  return createHmac("sha256", secret).update(purpose).digest();
}
const sessionKey = () => key("orbitbom panel session v2");

function sign(payload: string, k: Buffer) {
  return createHmac("sha256", k).update(payload).digest("base64url");
}

// `epoch` is the member's `panel_epoch` now: bumping it signs every one of their panels out.
export function panelSessionValue(memberId: string, epoch: number, now = Date.now()): string {
  const k = sessionKey();
  if (!k) throw new Error("ONSHAPE_TOKEN_KEY must be a random string of at least 32 characters.");
  const payload = `${memberId}.${epoch}.${Math.floor(now / 1000) + PANEL_MAX_AGE}`;
  return `${payload}.${sign(payload, k)}`;
}

export type PanelSession = { memberId: string; epoch: number };

// The member and epoch in a valid, unexpired panel cookie, or null. The epoch is checked against
// the member row by the caller (getMember reads that row anyway).
export function readPanelSession(value: string | undefined, now = Date.now()): PanelSession | null {
  const k = sessionKey();
  const parts = value?.split(".") ?? [];
  if (!k || parts.length !== 4) return null;
  const [memberId, epoch, exp, mac] = parts;
  if (!memberId || !/^\d+$/.test(epoch) || !/^\d+$/.test(exp) || !mac) return null;
  const expected = Buffer.from(sign(`${memberId}.${epoch}.${exp}`, k));
  const given = Buffer.from(mac);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return Number(exp) * 1000 > now ? { memberId, epoch: Number(epoch) } : null;
}

// The value the proxy puts in PANEL_SCOPE_HEADER on panel paths. Keyed, so the header can't be
// forged even on a path the proxy skips; the proxy also deletes whatever the client sent.
export function panelScopeToken(): string | null {
  const k = key("orbitbom panel scope");
  return k ? sign("panel", k) : null;
}

export function isPanelScope(header: string | null | undefined): boolean {
  const token = panelScopeToken();
  if (!token || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Set-Cookie lines for the panel cookie, one per panel path (a cookie has one path; the response's
// cookie jar keeps one per name, so these are appended as raw headers). `value` "" deletes them,
// and every response also deletes the legacy cookie.
export function panelCookieHeaders(value: string, now = Date.now()): string[] {
  const age = value ? PANEL_MAX_AGE : 0;
  const expires = new Date(value ? now + age * 1000 : 0).toUTCString();
  const attrs = (path: string) => `Path=${path}; Expires=${expires}; Max-Age=${age}; HttpOnly; Secure; SameSite=None; Partitioned`;
  return [
    ...PANEL_COOKIE_PATHS.map((path) => `${PANEL_COOKIE}=${value}; ${attrs(path)}`),
    `${LEGACY_PANEL_COOKIE}=; Path=/; Expires=${new Date(0).toUTCString()}; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`,
  ];
}

export function withPanelCookie<T extends { headers: Headers }>(response: T, value: string): T {
  for (const line of panelCookieHeaders(value)) response.headers.append("set-cookie", line);
  return response;
}

// The panel's secret poll token (never shown) and the short code it shows for the member to type.
export const newPanelToken = () => randomBytes(24).toString("base64url");
export const hashPanelCode = (code: string) => createHash("sha256").update(code).digest("hex");

// No 0/O, 1/I/L, 5/S, 2/Z or 8/B look-alike pairs' digits, so a code read off a screen is typed
// right: 26 signs, 8 of them (~2e11 codes) against 10 tries per member per 10 minutes.
const ALPHABET = "34679ABCDEFGHJKMNPQRTUVWXY";
export const USER_CODE_LENGTH = 8;

export function newUserCode(): string {
  let code = "";
  for (let i = 0; i < USER_CODE_LENGTH; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

// "k7pq-4xwm", "K7PQ 4XWM" → "K7PQ4XWM"; null when it can't be a code.
export function normalizeUserCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== USER_CODE_LENGTH) return null;
  return [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

export const showUserCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;
