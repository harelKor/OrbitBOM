// OrbitParts' service worker (Harel, 2026-11-13: installed app that opens fast and works offline).
//
// - The app's code (/_next/static: scripts, styles, fonts) comes from the device: each file's name
//   changes with its contents, so a saved copy never goes stale and the app opens without
//   downloading its code again. Next adds ?dpl=<commit> to these URLs (next.config.ts
//   deploymentId, which makes an old page reload after a deploy), so they are kept by path alone:
//   a file a deploy didn't change is still the device's copy after it (2026-12-30).
// - Pages always come from the server first, so nobody works from old data while online. A copy of
//   each page you open is kept; offline (or when the server takes too long) that copy is shown,
//   and the page's offline bar says from when (OfflineSupport.tsx asks here).
// - Never kept: /api, saves (server actions are POSTs), sign-in, the Onshape panel, MCP. Signed R2
//   links aren't ours (another origin) and pass straight through; 3D meshes have their own cache
//   (meshCache.ts).
// - Saved pages hold team data, and the shop's phones are shared, so they are deleted when someone
//   signs out (the POST to /auth/signout, whatever the server answers), and when the server says
//   the person here has no way in any more: it shows /login (their session ended or was ended
//   elsewhere) or /pending (removed from the team). Supabase being down is none of these: the server
//   answers 503 then (src/lib/supabase/proxy.ts), and the saved pages are what keeps working
//   (OPS2-6, 2026-12-24).
//
// - Web Push (plan/web-push.md, Harel 2026-12-21): shows the notifications the server sends
//   (lib/push/send.ts) and opens their page on a tap. The same moments turn them off for the
//   device, so a shared shop phone doesn't keep getting the last member's.
//
// Plain JS on purpose: served as-is from /public, no build step. Bump VERSION to drop every cache
// this file made.

const VERSION = "v5"; // v5: /_next/static kept by path, without ?dpl=
const STATIC = `orbit-static-${VERSION}`;
const PAGES = `orbit-pages-${VERSION}`;
const OURS = [STATIC, PAGES];
const SAVED_AT = "x-orbit-saved"; // ms since 1970, on each saved page
const LAST = "/__orbit/last-page"; // the URL of the page saved most recently
const MAX_STATIC = 1200;
const MAX_PAGES = 200;
// A page the server hasn't answered after this long shows its saved copy (shop Wi-Fi that's
// connected but not getting through); the server's answer still replaces the copy when it comes.
const SLOW_MS = 8000;

// Paths whose pages are never saved or answered from the cache.
const NOT_SAVED = /^\/(api|auth|login|invite|onshape|dev|pending|s|_next\/data|__orbit)(\/|$)/;
// Our own pictures in /public: kept, but checked again in the background.
const PICTURE = /^\/(categories|apps)\/|\.(png|ico|svg|webp|jpg)$/;

// Pages served from their saved copy, by URL, for the page to ask "am I a saved copy, from when?"
const servedFromCache = new Map();

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        // Older versions of these two; the mesh cache (orbit-meshes-*) is meshCache.ts's own.
        if (/^orbit-(static|pages)-/.test(name) && !OURS.includes(name)) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "saved-at" && event.ports[0]) {
    const at = servedFromCache.get(data.url) ?? null;
    servedFromCache.delete(data.url);
    event.ports[0].postMessage({ savedAt: at });
  }
});

// ---------- Web Push ----------

// { title, body, url, tag, dir, image } from lib/push/send.ts.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "OrbitParts", {
      body: data.body || "",
      tag: data.tag || undefined,
      dir: data.dir || "auto",
      image: typeof data.image === "string" && data.image.startsWith("https://") ? data.image : undefined,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: ourPath(data.url) },
    }),
  );
});

// A tap opens the notification's page: in an OrbitParts window already open, else a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(ourPath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        await client.focus();
        if ("navigate" in client) return client.navigate(target).catch(() => self.clients.openWindow(target));
        return;
      }
      return self.clients.openWindow(target);
    })(),
  );
});

// The browser replaced the subscription (keys rotated, expired): subscribe again with the
// server's key and hand the new one over, so notifications keep coming.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription;
      const res = await fetch("/api/push/key", { credentials: "same-origin" });
      if (!res.ok) return;
      const { key } = await res.json();
      if (!key) return;
      const sub = event.newSubscription || (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(key) }));
      await fetch("/api/push/subscription", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON(), replaces: old ? old.endpoint : null }),
      });
    })().catch(() => {}),
  );
});

// Only our own pages open from a notification.
function ourPath(url) {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") ? url : "/";
}

async function dropPushSubscription() {
  try {
    const sub = await self.registration.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
  } catch {
    // nothing to drop
  }
}

function fromBase64Url(s) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Sign out is a form, so it arrives here as a POST of its own.
  if (request.method === "POST" && url.pathname === "/auth/signout") {
    event.waitUntil(clearDevice());
    return;
  }
  if (request.method !== "GET") return;

  if (request.mode === "navigate") {
    if (url.pathname === "/login" || url.pathname === "/pending") {
      event.respondWith(signedOutPage(request));
      return;
    }
    if (NOT_SAVED.test(url.pathname)) return;
    event.respondWith(page(event, request, url));
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (PICTURE.test(url.pathname) && !url.pathname.startsWith("/__mesh-cache/")) {
    event.respondWith(staleWhileRevalidate(event, request));
  }
  // Everything else (RSC payloads, /api, server actions, the manifest) goes to the network as
  // usual. Offline, Next's router turns a failed in-app navigation into a full page load, which
  // lands in page() above.
});

// The next person on this device mustn't see the last one's pages, nor get their notifications (the
// server drops the row at its next send).
const clearDevice = () => Promise.all([caches.delete(PAGES), dropPushSubscription()]);

// /login and /pending. Only the page itself (a 200) means the person is out: someone signed in is
// redirected on, and a server that can't tell answers 503.
async function signedOutPage(request) {
  const response = await fetch(request).catch(() => null);
  if (response && response.ok) await clearDevice();
  return response || offlinePage();
}

const pageKey = (url) => url.origin + url.pathname + url.search;

async function page(event, request, url) {
  const cache = await caches.open(PAGES);
  const key = pageKey(url);
  let saving = null;
  const network = fetch(request).then(
    (response) => {
      // Only a whole, signed-in page: a redirect (to /login, or /go/<page> to its robot) comes back
      // opaque here and is passed on as it is.
      const html = (response.headers.get("content-type") || "").includes("text/html");
      if (response.ok && response.type === "basic" && html) saving = save(cache, key, response.clone());
      return response;
    },
    () => null,
  );
  // Keeps the worker alive to save the server's answer even when the saved copy went out first.
  event.waitUntil(network.then(() => saving));

  const saved = await cache.match(key);
  const quick = saved ? await Promise.race([network, new Promise((r) => setTimeout(() => r("slow"), SLOW_MS))]) : await network;
  // A server error (Caddy's 502 while Node restarts on a deploy, a 500) shows the saved copy when
  // there is one (audit 2026-11-25, OFF-1); with none, the error page as before.
  const failed = quick && quick !== "slow" && quick.status >= 500;
  if (quick && quick !== "slow" && !failed) return quick;
  // Online, a copy whose styles are gone (its version was replaced on the server) is worse than a
  // wait: it shows raw and huge (Harel, 2026-12-24).
  if (saved && quick === "slow" && !(await styled(saved.clone()))) return (await network) || offlinePage();
  if (saved) {
    servedFromCache.set(url.href, Number(saved.headers.get(SAVED_AT)) || null);
    return saved;
  }
  // Offline (or the server failed) with no copy of this page. The installed app opens at "/" (which redirects to the
  // robot last used) and the home-screen shortcuts at /go/<page>: open the page seen last instead.
  if (url.pathname === "/" || url.pathname.startsWith("/go/")) {
    const last = await cache.match(LAST);
    const lastUrl = last ? await last.text() : null;
    if (lastUrl) return Response.redirect(lastUrl, 302);
  }
  if (failed) return quick;
  return offlinePage();
}

// Whether every stylesheet of a saved page is on the device or still on the server.
async function styled(response) {
  const html = await response.text();
  const sheets = new Set([...html.matchAll(/<link[^>]+href="(\/_next\/static\/[^"]+\.css[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&")));
  const have = await Promise.all([...sheets].map((href) => cacheFirst(new Request(href)).then((r) => r.ok, () => false)));
  return have.every(Boolean);
}

async function save(cache, key, response) {
  try {
    const headers = new Headers(response.headers);
    headers.set(SAVED_AT, String(Date.now()));
    const body = await response.blob();
    await cache.put(key, new Response(body, { status: response.status, statusText: response.statusText, headers }));
    await cache.put(LAST, new Response(key));
    await trim(cache, MAX_PAGES);
  } catch {
    // Full or not allowed: it's only a copy.
  }
}

// The key a /_next/static file is kept under: its path only. The name is a hash of its contents,
// and the query is only the deploy's ?dpl=<commit>, which changes on every deploy.
const staticKey = (url) => url.origin + url.pathname;

async function cacheFirst(request) {
  const cache = await caches.open(STATIC);
  const key = staticKey(new URL(request.url));
  const hit = await cache.match(key);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) {
    cache.put(key, response.clone()).then(() => trim(cache, MAX_STATIC)).catch(() => {});
  }
  return response;
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  let saving = null;
  const network = fetch(request).then((response) => {
    if (response.ok) saving = cache.put(request, response.clone()).catch(() => {});
    return response;
  });
  event.waitUntil(network.then(() => saving, () => {}));
  return hit || network;
}

// Drops the oldest entries over `max` (keys() lists them in the order they were saved). Old
// builds' scripts stay until then, so a page saved before a deploy still opens offline.
async function trim(cache, max) {
  const keys = (await cache.keys()).filter((r) => !r.url.endsWith(LAST));
  for (const r of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(r);
}

function offlinePage() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0000cc"><title>Offline · OrbitParts</title>
<style>body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#f2f2f2;color:#111318}main{max-width:22rem;padding:1.5rem;text-align:center}h1{font-size:1.25rem;margin:0 0 .5rem}p{color:#555;line-height:1.45;margin:0 0 1.25rem}button,a{display:inline-flex;align-items:center;min-height:40px;padding:0 1rem;border-radius:.5rem;border:0;font:inherit;font-weight:600;text-decoration:none;cursor:pointer;margin:.25rem}button{background:#0000cc;color:#fff}a{background:#fff;color:#111318;box-shadow:0 0 0 1px #ddd}@media (prefers-color-scheme:dark){body{background:#111318;color:#eee}p{color:#aaa}a{background:#1c1f26;color:#eee;box-shadow:0 0 0 1px #333}}</style></head>
<body><main><h1>You're offline</h1><p>This page hasn't been opened on this device yet, so there's no saved copy. Pages you've opened before still work.</p><button onclick="location.reload()">Try again</button><a href="javascript:history.back()">Go back</a></main></body></html>`;
  return new Response(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
