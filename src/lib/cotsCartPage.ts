// What a cart button shows when some of the cart's parts can't go in by themselves (2026-12-28): each with
// how many to buy and its product page, then the button that opens the vendor's cart with the rest. They
// were left out without a word, or bought in a size nobody picked. It opens in a tab of its own, outside
// the app's pages, so the Hebrew is written under the English instead of switched to.
export type LeftOut = { name: string; amount: number; url: string; why: "link" | "size" | "silent" };

const WHY: Record<LeftOut["why"], [string, string]> = {
  link: ["its link can't fill a cart", "הקישור שלו לא יכול למלא עגלה"],
  size: ["pick the size in the store", "לבחור את המידה בחנות"],
  silent: ["the store didn't answer", "החנות לא ענתה"],
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const webLink = (url: string) => (/^https?:\/\//i.test(url) ? url : null);

export function leftOutPage(vendor: string, left: LeftOut[], cart: { href: string; count: number } | null): string {
  const n = left.length;
  const total = n + (cart?.count ?? 0);
  const rows = left.map((l) => {
    const url = webLink(l.url);
    const name = `<b dir="auto">${esc(l.name)}</b>`;
    return `<li><span>${url ? `<a href="${esc(url)}" target="_blank" rel="noreferrer">${name}</a>` : name}<small>${WHY[l.why][0]} · <bdi>${WHY[l.why][1]}</bdi></small></span><strong>× ${l.amount}</strong></li>`;
  });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(vendor)} cart · OrbitParts</title><style>
:root{color-scheme:light dark}body{font:16px/1.45 system-ui,sans-serif;max-width:36rem;margin:0 auto;padding:1.25rem}h1{font-size:1.25rem;margin:0}p{margin:.25rem 0 1rem}ul{list-style:none;padding:0;margin:0 0 1.25rem}
li{display:flex;gap:1rem;align-items:center;justify-content:space-between;padding:.6rem 0;border-top:1px solid #8885}li span{min-width:0;overflow-wrap:anywhere}li a{display:block;padding:.35rem 0}small{display:block;opacity:.75}strong{white-space:nowrap}
.go{display:block;text-align:center;padding:.85rem 1rem;border-radius:.75rem;background:#fbbf24;color:#111318;font-weight:700;text-decoration:none}</style></head><body>
<h1>${n} of ${total} parts can't go in the cart by ${n === 1 ? "itself" : "themselves"}</h1><p dir="rtl">${n} מתוך ${total} חלקים לא נכנסים לעגלה לבד</p>
<ul>${rows.join("")}</ul>${cart ? `<a class="go" href="${esc(cart.href)}">Open the cart with the other ${cart.count} · <bdi>פתיחת העגלה עם השאר</bdi></a>` : ""}</body></html>`;
}
