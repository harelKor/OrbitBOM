import { textLines } from "@/lib/reviews/claude";

// A comment's or reply's words. Claude's may hold bold, bullets and links (Harel, 2026-12-29); a long
// one is cut in the list, where a tap opens it whole (no links there: the text is a button).
export function CommentText({ c, short = false }: { c: { body: string; ai?: unknown }; short?: boolean }) {
  if (!c.ai) return <span translate="no">{c.body}</span>;
  return (
    <span translate="no" className={short ? "line-clamp-8" : "block"}>
      {textLines(c.body).map((line, i) => (
        <span key={i} className="block min-h-[1lh] text-start [unicode-bidi:plaintext]">
          {line.map((p, j) => {
            const look = p.bold ? "font-semibold" : undefined;
            return p.href && !short ? (
              <a key={j} href={p.href} target="_blank" rel="noopener noreferrer" className={`break-all text-accent-hover hover:underline ${look ?? ""}`}>{p.text}</a>
            ) : (
              <span key={j} className={look}>{p.text}</span>
            );
          })}
        </span>
      ))}
    </span>
  );
}
