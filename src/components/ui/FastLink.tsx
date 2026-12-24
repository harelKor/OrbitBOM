"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type LinkProps = React.ComponentProps<typeof Link>;

// How long the mouse rests on a link before its page is asked for: crossing the side panel on the
// way to something else shouldn't render every page it passes.
const REST_MS = 80;
// How long a link stays "wanted". Next asks again for every visible full-prefetch link after each
// save (a save drops the pages it kept), so a link that stayed wanted once hovered had the server
// render its page on every later save: after resting on five systems, one "+" cost six pages and
// three times the database traffic (2026-12-23). The page itself is kept 30 s (staleTimes).
const WANTED_MS = 2_000;

// A link that loads the whole next page (its data too) as soon as the pointer shows intent: the
// mouse resting on it, a touch or keyboard focus. Until then only the loading skeleton is
// prefetched, so a sidebar full of links doesn't render every page. By the time the click lands the
// page is usually there.
export function FastLink({ onMouseEnter, onMouseLeave, onTouchStart, onFocus, ...rest }: LinkProps) {
  const [intent, setIntent] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const want = () => {
    clearTimeout(timer.current);
    setIntent(true);
    timer.current = setTimeout(() => setIntent(false), WANTED_MS);
  };
  return (
    <Link
      {...rest}
      prefetch={intent ? true : null}
      onMouseEnter={(e) => {
        clearTimeout(timer.current);
        timer.current = setTimeout(want, REST_MS);
        onMouseEnter?.(e);
      }}
      onMouseLeave={(e) => {
        // Only a rest that hasn't happened yet is called off; a page already asked for may finish.
        if (!intent) clearTimeout(timer.current);
        onMouseLeave?.(e);
      }}
      onTouchStart={(e) => {
        want();
        onTouchStart?.(e);
      }}
      onFocus={(e) => {
        want();
        onFocus?.(e);
      }}
    />
  );
}

// A link that only changes the URL's query when it stays on the current page (To Fab's machine
// boxes): the page filters on the client from useSearchParams, so the click is instant and makes
// no server request. From another page it is a FastLink.
export function ShallowLink({ href, onClick, ...rest }: Omit<LinkProps, "href"> & { href: string }) {
  const pathname = usePathname();
  return (
    <FastLink
      href={href}
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        if (href.split("?")[0] !== pathname) return;
        e.preventDefault();
        window.history.pushState(null, "", href);
      }}
    />
  );
}
