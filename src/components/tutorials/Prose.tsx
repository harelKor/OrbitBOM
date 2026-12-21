import Link from "next/link";
import { Fragment } from "react";
import { onlyEn, onlyHe } from "./Dual";

// A tutorial's text: a small Markdown subset (see `Step.body` in src/lib/tutorials/types.ts), so
// content files stay plain strings and every tutorial looks the same. No HTML, nothing clever.
// `only`: one language's copy on a page that carries both (`Dual.tsx`). The word list never touches
// tutorial text (its Markdown splits sentences around bold words): Hebrew mode shows the tutorial's
// own Hebrew copy instead.
export function Prose({ text, className = "", only }: { text: string; className?: string; only?: "en" | "he" }) {
  const blocks = text.trim().split(/\n\s*\n/);
  return (
    <div translate="no" {...(only === "en" ? onlyEn : only === "he" ? onlyHe : {})} className={`space-y-3 text-[0.9375rem] leading-relaxed text-fg-2 ${className}`}>
      {blocks.map((block, i) => {
        const lines = block.split("\n").map((l) => l.trim());
        if (lines.every((l) => /^[-*] /.test(l)))
          return (
            <ul key={i} className="list-disc space-y-1 ps-5 marker:text-subtle">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.slice(2))}</li>
              ))}
            </ul>
          );
        if (lines.every((l) => /^\d+\. /.test(l)))
          return (
            <ol key={i} className="list-decimal space-y-1 ps-5 marker:font-semibold marker:text-subtle">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\d+\. /, ""))}</li>
              ))}
            </ol>
          );
        if (lines.every((l) => l.startsWith(">")))
          return (
            <p key={i} className="rounded-lg border border-accent/25 bg-accent/8 px-3 py-2 text-sm text-fg-2">
              {inline(lines.map((l) => l.replace(/^>\s?/, "")).join(" "))}
            </p>
          );
        return <p key={i}>{inline(lines.join(" "))}</p>;
      })}
    </div>
  );
}

const TOKEN = /\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`|\[(.+?)\]\((.+?)\)/g;

export function inline(text: string) {
  const out: React.ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = n++;
    if (m[1]) out.push(<strong key={key} className="font-semibold text-fg">{m[1]}</strong>);
    else if (m[2]) out.push(<em key={key}>{m[2]}</em>);
    else if (m[3])
      out.push(
        <kbd key={key} className="rounded border border-line-strong bg-raised px-1.5 py-px font-sans text-[0.8125rem] font-medium text-fg whitespace-nowrap">
          {m[3]}
        </kbd>,
      );
    else if (m[4] && m[5])
      out.push(
        m[5].startsWith("/") ? (
          <Link key={key} href={m[5]} className="font-medium text-accent underline decoration-accent/30 underline-offset-2 hover:decoration-accent dark:text-[#8aa0ff]">
            {m[4]}
          </Link>
        ) : (
          <a key={key} href={m[5]} target="_blank" rel="noreferrer" className="font-medium text-accent underline decoration-accent/30 underline-offset-2 hover:decoration-accent dark:text-[#8aa0ff]">
            {m[4]}
          </a>
        ),
      );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <Fragment>{out}</Fragment>;
}

// Prose without its marks, for search snippets and the popup.
export const plain = (text: string) => text.replace(TOKEN, (_m, b, i, c, l) => b ?? i ?? c ?? l ?? "").replace(/^[-*>] |^\d+\. /gm, "");
