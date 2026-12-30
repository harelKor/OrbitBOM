import "server-only";
import { AwsClient } from "aws4fetch";
import { contentDisposition } from "@/lib/http/disposition";
import { recordDeleted, recordStored } from "./ledger";
import { tooBig, uploadSizeProblem } from "./uploads";

// Cloudflare R2 through its S3 API (plan §1). The browser uploads and downloads with short-lived
// presigned URLs, so files never pass through our small app server (on Vercel there was also a
// 4.5 MB body limit) and the keys stay on the server. R2_ENDPOINT overrides the endpoint for local S3 emulators.

// One client per set of settings: aws4fetch keeps the derived signing key inside the client, so
// reusing it saves redoing the whole key chain for every link (a page signs hundreds of them).
let made: { id: string; value: { client: AwsClient; base: string; bucket: string } } | null = null;
function config() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_ENDPOINT } = process.env;
  if (!R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET || !(R2_ENDPOINT || R2_ACCOUNT_ID)) return null;
  const id = [R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_ENDPOINT].join("|");
  if (made?.id !== id) made = { id, value: newConfig(R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_ENDPOINT) };
  return made.value;
}

function newConfig(R2_ACCOUNT_ID: string | undefined, R2_ACCESS_KEY_ID: string, R2_SECRET_ACCESS_KEY: string, R2_BUCKET: string, R2_ENDPOINT: string | undefined) {
  const endpoint = R2_ENDPOINT || `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  return {
    client: new AwsClient({
      accessKeyId: R2_ACCESS_KEY_ID,
      secretAccessKey: R2_SECRET_ACCESS_KEY,
      service: "s3",
      region: "auto",
    }),
    base: `${endpoint.replace(/\/$/, "")}/${R2_BUCKET}`,
    bucket: R2_BUCKET,
  };
}

export class StorageNotConfiguredError extends Error {
  constructor() {
    super("File storage isn't set up yet (R2 settings are missing; see docs/setup.md).");
  }
}

function mustConfig() {
  const c = config();
  if (!c) throw new StorageNotConfiguredError();
  return c;
}

export const storageConfigured = () => config() !== null;

// The address of a stored file. "." and ".." are never part of a key the app makes, and a URL would
// read them as folders, so a key holding one is refused here for every caller.
export function objectUrl(base: string, key: string) {
  const pieces = key.split("/");
  if (pieces.some((p) => p === "." || p === "..")) throw new Error("Bad file key.");
  return new URL(`${base}/${pieces.map(encodeURIComponent).join("/")}`);
}

async function presign(method: "GET" | "PUT", key: string, expiresSeconds: number, params: Record<string, string> = {}) {
  const { client, base } = mustConfig();
  const url = objectUrl(base, key);
  url.searchParams.set("X-Amz-Expires", String(expiresSeconds));
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const signed = await client.sign(new Request(url, { method }), { aws: { signQuery: true } });
  return signed.url;
}

// A browser upload's PUT, signed with the file's exact length: R2 takes only a body of that size,
// so what is stored is what the daily cap counted (uploadCap.ts). aws4fetch leaves content-length
// out of the signature unless every header is signed; the browser sets it itself from the Blob.
export async function presignUpload(key: string, bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error("Bad upload size.");
  const { client, base } = mustConfig();
  const url = objectUrl(base, key);
  url.searchParams.set("X-Amz-Expires", "600");
  const signed = await client.sign(url.toString(), { method: "PUT", headers: { "content-length": String(bytes) }, aws: { signQuery: true, allHeaders: true } });
  noteStarted(key, bytes);
  return signed.url;
}

// The size each upload was signed for, by key, so its finish can check what arrived against it. In
// memory (on globalThis, one map however many copies of this module the build makes): after a
// restart a finish falls back to the size limit of its kind, and the length in the signature
// still holds.
type Started = Map<string, { bytes: number; at: number }>;
const holder = globalThis as unknown as { orbitUploads?: Started };
const started: Started = (holder.orbitUploads ??= new Map());
const KEEP_STARTED_MS = 6 * 3600 * 1000;
function noteStarted(key: string, bytes: number) {
  const now = Date.now();
  if (started.size > 2000) for (const [k, v] of started) if (now - v.at > KEEP_STARTED_MS) started.delete(k);
  started.delete(key);
  started.set(key, { bytes, at: now });
  if (started.size > 5000) started.delete(started.keys().next().value!);
}
// What the upload under `key` was started at, or null when this server didn't start it.
export function startedBytes(key: string): number | null {
  const hit = started.get(key);
  return hit && Date.now() - hit.at <= KEEP_STARTED_MS ? hit.bytes : null;
}
export const UPLOAD_SIZE_CHANGED = "The upload isn't the size it started at. Try again.";

// Image links that stay the same for six hours, so the browser can cache thumbnails between
// page loads. Signing is local (no network), so a page of 200 cards costs nothing.
const WINDOW_MS = 6 * 3600 * 1000;
// The link for a key is the same for the whole window, so each one is signed once per window
// instead of on every page render.
const signedImages = new Map<string, { slot: number; client: AwsClient; url: string }>();
const MAX_SIGNED = 5000;
export async function imageUrl(key: string) {
  const c = config();
  if (!c) return null;
  const slot = Math.floor(Date.now() / WINDOW_MS);
  const hit = signedImages.get(key);
  if (hit && hit.slot === slot && hit.client === c.client) return hit.url;
  const url = await signImage(c, key, slot);
  signedImages.delete(key);
  signedImages.set(key, { slot, client: c.client, url });
  if (signedImages.size > MAX_SIGNED) signedImages.delete(signedImages.keys().next().value!);
  return url;
}

async function signImage(c: { client: AwsClient; base: string }, key: string, slot: number) {
  const start = new Date(slot * WINDOW_MS);
  const url = objectUrl(c.base, key);
  url.searchParams.set("X-Amz-Expires", String((2 * WINDOW_MS) / 1000));
  const signed = await c.client.sign(new Request(url), {
    aws: { signQuery: true, datetime: start.toISOString().replace(/[:-]|\.\d{3}/g, "") },
  });
  return signed.url;
}

// `contentType` overrides the stored one, so a PDF or SVG uploaded without it still opens inline.
export function presignDownload(key: string, filename: string, inline = true, contentType?: string | null) {
  return presign("GET", key, 300, {
    "response-content-disposition": contentDisposition(filename, inline),
    ...(contentType ? { "response-content-type": contentType } : {}),
  });
}

export async function objectExists(key: string) {
  const { client, base } = mustConfig();
  const res = await client.fetch(objectUrl(base, key), { method: "HEAD" });
  return res.ok;
}

// The stored object's size in bytes, or null when there is none. A finished upload is read here, so
// what it's kept and counted as is what arrived.
export async function objectSize(key: string): Promise<number | null> {
  const { client, base } = mustConfig();
  const res = await client.fetch(objectUrl(base, key), { method: "HEAD" });
  if (!res.ok) return null;
  const n = Number(res.headers.get("content-length"));
  return Number.isFinite(n) ? n : null;
}

// A browser upload checked once it arrived (audit 2026-11-25, SEC-4): past R2's free 10 GB the card
// on file pays. Bigger than its kind allows, or than the size its upload was started at: the
// object is deleted. Returns the reason to show, or null when it's fine. `what`: "photo", "picture".
export const PHOTO_MAX_BYTES = 3 * 2 ** 20; // a 1200 px JPEG shrunk in the browser is well under 1 MB
export async function checkUpload(key: string, maxBytes: number, what = "photo"): Promise<string | null> {
  const size = await objectSize(key);
  if (size === null) return `The ${what} didn't reach file storage. Try again.`;
  const bad = uploadSizeProblem(size, maxBytes, startedBytes(key));
  if (bad) {
    await deleteObject(key).catch(() => {});
    return bad === "kind" ? tooBig(what, maxBytes) : UPLOAD_SIZE_CHANGED;
  }
  return null;
}


// R2 needs a Content-Length on uploads. A signed Request carries its body as a stream, which
// can go out chunked (no length) through the server's fetch, so the bytes are sent directly
// with their length.
export async function putObject(key: string, body: ArrayBuffer | Uint8Array, contentType: string, versionId?: string | null) {
  const { client, base } = mustConfig();
  const bytes = new Uint8Array(body instanceof Uint8Array ? body : new Uint8Array(body)) as Uint8Array<ArrayBuffer>;
  const headers = { "content-type": contentType, "content-length": String(bytes.byteLength) };
  const signed = await client.sign(objectUrl(base, key).toString(), { method: "PUT", headers, body: bytes });
  const res = await fetch(signed.url, { method: "PUT", headers: signed.headers, body: bytes, cache: "no-store" });
  if (!res.ok) throw new Error(`R2 upload failed (${res.status})`);
  await recordStored(key, bytes.byteLength, versionId);
}

export async function getObject(key: string) {
  const { client, base } = mustConfig();
  const res = await client.fetch(objectUrl(base, key));
  return res.ok ? res : null;
}

export async function deleteObject(key: string) {
  const c = config();
  if (!c) return;
  const res = await c.client.fetch(objectUrl(c.base, key), { method: "DELETE" });
  if (res.ok || res.status === 404) await recordDeleted(key);
}

// A copy of an object under another key, made inside the bucket (S3 CopyObject: one Class A
// operation, no bytes through the server). False when there was nothing to copy. Used where two
// rows must not share a key, because deleting one row's file deletes its object (Copy setup from
// Robot B, Harel 2026-12-16).
export async function copyObject(from: string, to: string): Promise<boolean> {
  const { client, base, bucket } = mustConfig();
  const source = `/${bucket}/${from.split("/").map(encodeURIComponent).join("/")}`;
  const res = await client.fetch(objectUrl(base, to), { method: "PUT", headers: { "x-amz-copy-source": source } });
  if (res.status === 404) return false;
  // S3 may answer 200 with an error in the body when a copy fails part-way.
  const body = await res.text();
  if (!res.ok || body.includes("<Error>")) throw new Error(`R2 copy failed (${res.status})`);
  const size = await objectSize(to);
  if (size !== null) await recordStored(to, size);
  return true;
}

export type ListedObject = { key: string; bytes: number; modified: Date };

// Every object in the bucket (or under a prefix), 1,000 per call (the nightly storage recount).
export async function listObjects(prefix?: string): Promise<ListedObject[]> {
  const { client, base } = mustConfig();
  const out: ListedObject[] = [];
  let token: string | null = null;
  for (let page = 0; page < 1000; page++) {
    const url = new URL(base);
    url.searchParams.set("list-type", "2");
    url.searchParams.set("max-keys", "1000");
    if (prefix) url.searchParams.set("prefix", prefix);
    if (token) url.searchParams.set("continuation-token", token);
    const res = await client.fetch(url);
    if (!res.ok) throw new Error(`R2 list failed (${res.status})`);
    const xml = await res.text();
    for (const [, body] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = body.match(/<Key>([\s\S]*?)<\/Key>/)?.[1];
      const size = body.match(/<Size>(\d+)<\/Size>/)?.[1];
      const modified = body.match(/<LastModified>([^<]+)<\/LastModified>/)?.[1];
      if (key && size) out.push({ key: unescapeXml(key), bytes: Number(size), modified: modified ? new Date(modified) : new Date() });
    }
    token = xml.includes("<IsTruncated>true</IsTruncated>") ? (xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1] ?? null) : null;
    if (!token) break;
    token = unescapeXml(token);
  }
  return out;
}

const unescapeXml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, "&");

// "parts/<partId>/gcode/<random>-My_Part.gcode"
export function fileKey(prefix: string, filename: string) {
  const safe = filename.replace(/[^\w.\-]+/g, "_").slice(-120) || "file";
  return `${prefix}/${crypto.randomUUID().slice(0, 8)}-${safe}`;
}

// Whether a key sent back by a browser is one fileKey made under this prefix.
export const isFileKey = (prefix: string, key: string) => key.startsWith(`${prefix}/`) && /^[0-9a-f]{8}-[\w.\-]{1,120}$/.test(key.slice(prefix.length + 1));
