"use client";

// A small tag in the strip for one linked thing: a press shows it, × takes it off.
export function LinkChip({ text, part, title, bad, onPress, onDrop }: { text: string; part?: string | null; title?: string; bad?: boolean; onPress?: () => void; onDrop?: () => void }) {
  const look = `inline-flex h-6 max-w-full items-center rounded-full border text-[0.6875rem] font-semibold ${bad ? "border-bad/40 text-bad" : "border-accent/40 bg-accent/10 text-accent-hover"}`;
  const words = (
    <span className="truncate px-2">
      {text && <span className="tabular-nums">{text}</span>}
      {part && (
        <span translate="no" dir="auto">
          {text ? " · " : ""}
          {part}
        </span>
      )}
    </span>
  );
  return (
    <span className={look} title={title}>
      {onPress ? (
        <button type="button" onClick={onPress} className="min-w-0 truncate rounded-full hover:bg-accent/15">
          {words}
        </button>
      ) : (
        words
      )}
      {onDrop && (
        <button type="button" onClick={onDrop} aria-label={`Remove ${text || part}`} title="Remove" className="-ms-1 flex size-6 shrink-0 items-center justify-center rounded-full text-sm leading-none text-muted hover:bg-raised hover:text-fg">
          ×
        </button>
      )}
    </span>
  );
}
