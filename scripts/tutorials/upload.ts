/**
 * Upload the tutorial videos to R2 (plan/tutorials.md → Videos; Harel OK'd it, 2026-12-01).
 *
 *   npm run tutorials:upload -- --dry-run     list what it would send, send nothing
 *   npm run tutorials:upload                  send new and changed files
 *
 * First converts hand-made clips (scripts/tutorials/clips/<slug>/<n>.gif | webm | …) into out/ and
 * updates src/content/tutorials/videos.json (videos.ts; commit that file with the clips' tutorials).
 * Then sends scripts/tutorials/out/<slug>/<n>.mp4 | .jpg to R2 as tutorials/<slug>/<n>.mp4 | .jpg.
 * A file whose R2 copy has the same MD5 (R2's ETag for a plain upload) is skipped. Needs the app's R2 settings (R2_ACCOUNT_ID or R2_ENDPOINT, R2_ACCESS_KEY_ID,
 * R2_SECRET_ACCESS_KEY, R2_BUCKET) in the environment or in .env.tutorials (git-ignored, like every
 * .env file); the local .env.local deliberately has none. Never deletes anything in R2.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { AwsClient } from "aws4fetch";
import { config } from "dotenv";
import { fail } from "./local";
import { refreshVideos } from "./videos";

config({ path: ".env.tutorials", quiet: true });

const DIR = resolve("scripts/tutorials");
const OUT = join(DIR, "out");
const NAME = /^(\d{1,3})\.(mp4|jpg)$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TYPES: Record<string, string> = { mp4: "video/mp4", jpg: "image/jpeg" };
const PREFIX = "tutorials";

type LocalFile = { key: string; path: string; size: number; md5: string; type: string };

function localFiles(): LocalFile[] {
  const files: LocalFile[] = [];
  if (!existsSync(OUT)) return files;
  for (const slug of readdirSync(OUT)) {
    const dir = join(OUT, slug);
    if (!SLUG.test(slug) || !statSync(dir).isDirectory()) continue;
    for (const name of readdirSync(dir)) {
      const m = NAME.exec(name);
      if (!m) continue;
      const path = join(dir, name);
      const body = readFileSync(path);
      files.push({ key: `${PREFIX}/${slug}/${name}`, path, size: body.length, md5: createHash("md5").update(body).digest("hex"), type: TYPES[m[2]] });
    }
  }
  return files.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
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
  refreshVideos();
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
    console.log(`  ${dryRun ? "would send" : "sending"} ${f.key} (${kb(f.size)}, ${state})`);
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
