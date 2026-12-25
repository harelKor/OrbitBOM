import { NextResponse } from "next/server";

// What the proxy answers while Supabase can't say who is asking (session.ts). A 503, so the service
// worker shows the page's saved copy when the device has one, and nothing takes it for a sign-out.
// Plain HTML with no scripts: it must work with nothing else of the app loaded. Hebrew mode lives in
// the browser, so both languages are written out. href="" is the same address again.
export function signInDown(path: string): NextResponse {
  const headers = { "Cache-Control": "no-store", "Retry-After": "60" };
  if (path.startsWith("/api/")) return NextResponse.json({ error: "Sign-in is down. Try again in a few minutes." }, { status: 503, headers });
  return new NextResponse(PAGE, { status: 503, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign-in is down · OrbitParts</title>
<style>body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#f2f2f2;color:#111318}main{max-width:22rem;padding:1.5rem;text-align:center}h1{font-size:1.25rem;margin:0 0 .5rem}p{color:#555;line-height:1.45;margin:0 0 1.25rem}a{display:inline-flex;align-items:center;min-height:40px;padding:0 1rem;border-radius:.5rem;font-weight:600;text-decoration:none;background:#0000cc;color:#fff}@media (prefers-color-scheme:dark){body{background:#111318;color:#eee}p{color:#aaa}}</style></head>
<body><main><h1>Sign-in is down</h1><p>The service that checks who you are isn't answering. You haven't been signed out and saved work is safe. Try again in a few minutes.</p><p lang="he" dir="rtl">שירות ההתחברות לא עונה כרגע. לא נותקתם, ומה ששמרתם נשאר. נסו שוב בעוד כמה דקות.</p><a href="">Try again · נסו שוב</a></main></body></html>`;
