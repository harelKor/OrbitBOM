import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// Write tools preview first and apply only with the confirm_token from that preview (plan §6).
// The token is an HMAC over the member, the tool, its exact arguments and, where the tool gives one,
// the state its preview was made on (`state`: the stock then, the BOM changes shown), so it can't be
// reused for a different change, and it expires after 15 minutes. A token applies once: the ones used
// are kept in this server's memory until they expire (one server process, so a restart inside
// the 15 minutes is the only gap; audit 2026-12-20 Q1).

const TTL_MS = 15 * 60 * 1000;

function key() {
  const secret = process.env.MCP_SECRET || process.env.CRON_SECRET;
  if (!secret) throw new Error("Set MCP_SECRET (any long random string) to use the MCP server.");
  return secret;
}

// Arguments in a stable order, without the confirmation fields themselves.
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .filter((k) => k !== "confirm_token" && k !== "confirm_large" && (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

const mac = (memberId: string, tool: string, args: unknown, exp: number, state: string) =>
  createHmac("sha256", key()).update(`${memberId}\n${tool}\n${exp}\n${canonical(args)}\n${state}`).digest("base64url");

export function confirmToken(memberId: string, tool: string, args: unknown, now = Date.now(), state = "") {
  const exp = now + TTL_MS;
  return `${exp}.${mac(memberId, tool, args, exp, state)}`;
}

export function checkConfirmToken(token: string, memberId: string, tool: string, args: unknown, now = Date.now(), state = "") {
  const [expText, sig] = token.split(".");
  const exp = Number(expText);
  if (!sig || !Number.isFinite(exp) || exp < now) return false;
  const expected = Buffer.from(mac(memberId, tool, args, exp, state));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// Tokens already applied, with their expiry. Pruned on each claim and capped, so a flood of
// applies can't grow it without bound (the oldest ones go first; they expire first anyway).
const used = new Map<string, number>();
const MAX_USED = 5000;

// Marks the token as used. False when it was already used and hasn't expired yet. Runs with no
// await between the check and the mark, so two applies at once can't both claim it. A failed apply
// keeps it used: some tools save in several steps, and a repeat would do the first ones twice
//. The next try previews again, on what is there now.
export function claimConfirmToken(token: string, now = Date.now()) {
  for (const [t, exp] of used) if (exp < now) used.delete(t);
  if (used.has(token)) return false;
  while (used.size >= MAX_USED) used.delete(used.keys().next().value!);
  used.set(token, Number(token.split(".")[0]) || now + TTL_MS);
  return true;
}
