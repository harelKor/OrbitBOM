"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const EVERY_MS = 20_000;

// While someone waits for an admin, the page asks again by itself: once they're approved it sends
// them into the app. Only while it's looked at, and at once when they come back to it.
export function Waiting() {
  const router = useRouter();
  useEffect(() => {
    let last = Date.now();
    const check = () => {
      // Offline a refresh would load the browser's error page in place of this one. Focus and
      // visibilitychange come together: one check for both.
      if (document.visibilityState !== "visible" || !navigator.onLine || Date.now() - last < 1000) return;
      last = Date.now();
      router.refresh();
    };
    const timer = setInterval(check, EVERY_MS);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [router]);
  return null;
}
