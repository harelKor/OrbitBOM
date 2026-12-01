"use client";

import { usePathname } from "next/navigation";
import { FastLink } from "@/components/ui/FastLink";
import { Icon } from "@/components/ui/Icon";
import { CATEGORIES } from "@/content/tutorials/categories";

// The Tutorials categories: a column on a PC, a strip that scrolls sideways on a phone.
export function TutorialsNav() {
  const pathname = usePathname();
  const current = pathname.split("/")[2] ?? null;
  const link = (href: string, active: boolean) =>
    `press flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors pointer-coarse:min-h-10 ${
      active ? "bg-accent/12 font-semibold text-accent dark:text-white" : "text-fg-2 hover:bg-raised hover:text-fg"
    }`;
  return (
    <nav aria-label="Tutorial categories" className="max-lg:-mx-4 max-lg:mb-4 max-lg:overflow-x-auto max-lg:px-4 max-lg:[scrollbar-width:none] md:max-lg:-mx-6 md:max-lg:px-6">
      <div className="flex gap-1 max-lg:w-max lg:sticky lg:top-[calc(var(--topbar-h,2.75rem)+1rem)] lg:flex-col">
        <FastLink href="/tutorials" className={link("/tutorials", current === null)}>
          <Icon name="help" className="h-4 w-4 shrink-0" />
          All tutorials
        </FastLink>
        <div className="my-1 hidden border-t border-line lg:block" />
        {CATEGORIES.map((c) => (
          <FastLink key={c.id} href={`/tutorials/${c.id}`} className={link(`/tutorials/${c.id}`, current === c.id)}>
            <Icon name={c.icon} className="h-4 w-4 shrink-0" />
            {c.title}
          </FastLink>
        ))}
      </div>
    </nav>
  );
}
