"use client";

import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { PanelAccount } from "./PanelAccount";

// The one head of every page inside Onshape (Harel, 2027-01-02: "currently its a little confusing and odd"): back, what
// this page is, whose tab it's on, the page's own small buttons, and who is signed in.
// `query`: the open tab, for the way back to the first page; the first page itself has none. `busy`: a change is being
// made in Onshape by this page, so it can't be left.
export function Head({ title, query, robot, name, busy = false, onBack, children }: { title: string; query?: string; robot?: string | null; name?: string | null; busy?: boolean; onBack?: () => void; children?: React.ReactNode }) {
  const arrow = <Icon name="chevron" className="h-4 w-4 rotate-180" />;
  const back = "flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-fg";
  return (
    <header className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b border-line bg-surface px-3 text-sm">
      {busy && (query !== undefined || onBack) ? (
        <span className={`${back} opacity-40`}>{arrow}</span>
      ) : onBack ? (
        <button type="button" onClick={onBack} aria-label="Back" title="Back" className={`-ms-1.5 ${back}`}>
          {arrow}
        </button>
      ) : query !== undefined ? (
        <Link href={`/onshape/panel?${query}`} aria-label="Back" title="Back" className={`-ms-1.5 ${back}`}>
          {arrow}
        </Link>
      ) : null}
      <h1 className="min-w-0 truncate text-base font-bold" title={title}>{title}</h1>
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted">
        {robot && (
          <span translate="no" className="shrink-0 rounded bg-accent px-1.5 py-0.5 font-semibold text-white">
            {robot}
          </span>
        )}
        {name && (
          <span translate="no" dir="auto" className="truncate" title={name}>
            {name}
          </span>
        )}
      </span>
      {children}
      <PanelAccount />
    </header>
  );
}

// Reads what the page shows again.
export const Again = ({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) => (
  <button type="button" onClick={onClick} disabled={disabled} aria-label="Read again" title="Read again" className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-fg active:scale-[0.98] disabled:opacity-40">
    <Icon name="turn" className="h-4 w-4" />
  </button>
);

// A page with nothing to show but a reason.
export const Said = ({ title, query, children }: { title: string; query?: string; children: React.ReactNode }) => (
  <div className="text-sm">
    <Head title={title} query={query} />
    <div className="space-y-3 p-4 text-muted">{children}</div>
  </div>
);
