/**
 * Upload the tutorial videos to R2 (plan/tutorials.md → Videos; Harel OK'd it, 2026-12-01).
 *
 *   npm run tutorials:upload -- --dry-run     list what it would send, send nothing
 *   npm run tutorials:upload                  send new and changed files
 *
 * Sends scripts/tutorials/out/<slug>/<n>.mp4 | .jpg (recorded) and scripts/tutorials/clips/<slug>/<n>.mp4 | .jpg
 * (hand-made Onshape clips; one there wins over a recording of the same name) to R2 as
 * tutorials/<slug>/<n>.mp4 | .jpg. A file whose R2 copy has the same MD5 (R2's ETag for a plain
 * upload) is skipped. Needs the app's R2 settings (R2_ACCOUNT_ID or R2_ENDPOINT, R2_ACCESS_KEY_ID,
 * R2_SECRET_ACCESS_KEY, R2_BUCKET) in the environment or in .env.tutorials (git-ignored, like every
 * .env file); the local .env.local deliberately has none. Never deletes anything in R2.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { AwsClient } from "aws4fetch";
import { config } from "dotenv";
import { fail } from "./local";

config({ path: ".env.tutorials", quiet: true });

const DIR = resolve("scripts/tutorials");
const SOURCES = [join(DIR, "out"), join(DIR, "clips")]; // later wins
const NAME = /^(\d{1,3})\.(mp4|jpg)$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TYPES: Record<string, string> = { mp4: "video/mp4", jpg: "image/jpeg" };
const PREFIX = "tutorials";

type LocalFile = { key: string; path: string; size: number; md5: string; type: string; from: string };

function localFiles(): LocalFile[] {
  const byKey = new Map<string, LocalFile>();
  for (const root of SOURCES) {
    if (!existsSync(root)) continue;
    for (const slug of readdirSync(root)) {
      const dir = join(root, slug);
      if (!SLUG.test(slug) || !statSync(dir).isDirectory()) continue;
      for (const name of readdirSync(dir)) {
        const m = NAME.exec(name);
        if (!m) {
          console.warn(`  skipped ${slug}/${name} (only <n>.mp4 and <n>.jpg are uploaded)`);
          continue;
        }
        const path = join(dir, name);
        const body = readFileSync(path);
        const key = `${PREFIX}/${slug}/${name}`;
        const prev = byKey.get(key);
        if (prev) console.warn(`  ${slug}/${name}: the hand-made clip replaces the recording`);
        byKey.set(key, { key, path, size: body.length, md5: createHash("md5").update(body).digest("hex"), type: TYPES[m[2]], from: root === SOURCES[1] ? "clips" : "out" });
      }
    }
  }
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
}

function r2() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_ENDPOINT } = process.env;
  if (!R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET || !(R2_ENDPOINT || R2_ACCOUNT_ID)) return null;
  const endpoint = (R2_ENDPOINT || `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`).replace(/\/$/, "");
  const client = new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, service: "s3", region: "auto" });
  const url = (key: string) => `${endpoint}/${R2_BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;
  return { client, url, bucket: R2_BUCKET, endpoint };
}

const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const files = localFiles();
  if (!files.length) fail("Nothing to upload: record clips first (npm run tutorials:record -- <slug>) or put hand-made ones in scripts/tutorials/clips/<slug>/.");
  const store = r2();
  if (!store && !dryRun) fail("No R2 settings (R2_ACCOUNT_ID / R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET) in the environment or .env.tutorials.");
  console.log(store ? `R2 bucket "${store.bucket}" at ${new URL(store.endpoint).host}${dryRun ? " (dry run: nothing is sent)" : ""}` : "Dry run without R2 settings: can't tell which files R2 already has, so every file is listed.");

  let send = 0;
  let same = 0;
  let bytes = 0;
  for (const f of files) {
    let state = "new";
    if (store) {
      const head = await store.client.fetch(store.url(f.key), { method: "HEAD" });
      if (head.ok) {
        const etag = (head.headers.get("etag") ?? "").replace(/"/g, "");
        state = etag === f.md5 ? "same" : "changed";
      } else if (head.status !== 404) fail(`R2 answered ${head.status} for ${f.key}.`);
    }
    if (state === "same") {
      same++;
      continue;
    }
    send++;
    bytes += f.size;
    console.log(`  ${dryRun ? "would send" : "sending"} ${f.key} (${kb(f.size)}, ${state}${f.from === "clips" ? ", hand-made" : ""})`);
    if (dryRun || !store) continue;
    const res = await store.client.fetch(store.url(f.key), {
      method: "PUT",
      body: readFileSync(f.path),
      headers: { "content-type": f.type, "cache-control": "public, max-age=86400" },
    });
    if (!res.ok) fail(`Upload of ${f.key} failed: ${res.status} ${await res.text()}`);
  }
  console.log(`${dryRun ? "Would send" : "Sent"} ${send} file(s), ${kb(bytes)}; ${same} unchanged. Total in tutorials/: ${kb(files.reduce((s, f) => s + f.size, 0))}.`);
}

main().catch((e) => fail((e as Error).message));
