// One of the things an unlinked tab can become (Harel, 2027-01-02): a line that opens to its form, one open at a time, so
// the page reads as one question with its answers.
export const Choice = ({ title, sub, open = false, children }: { title: string; sub: string; open?: boolean; children: React.ReactNode }) => (
  <details name="what" open={open} className="group rounded-lg border border-line bg-surface open:border-accent/60">
    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-3 py-2 [&::-webkit-details-marker]:hidden">
      <span className="size-4 shrink-0 rounded-full border-2 border-line-strong group-open:border-[5px] group-open:border-accent" />
      <span className="min-w-0 flex-1">
        <b className="block">{title}</b>
        <span className="block text-xs text-muted">{sub}</span>
      </span>
    </summary>
    <div className="border-t border-line p-3">{children}</div>
  </details>
);
