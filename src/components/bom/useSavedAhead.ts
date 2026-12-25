"use client";

import { useEffect, useMemo, useRef, useState } from "react";

// `state` with the changes that were saved while the page couldn't be read again (usePartSave's
// `ahead`), so they stay on screen instead of dropping back. `sent` is the server's own prop: when a
// newer one arrives it already holds them, and they are let go.
export function useSavedAhead<T, C>(state: T, sent: unknown, apply: (state: T, change: C) => T): [T, (change: C) => () => () => void] {
  const [kept, setKept] = useState<{ sent: unknown; changes: C[] }>({ sent, changes: [] });
  const latest = useRef(sent);
  useEffect(() => {
    latest.current = sent;
  }, [sent]);
  const changes = kept.sent === sent ? kept.changes : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `apply` is made on every render; the changes decide
  const shown = useMemo(() => (changes ?? []).reduce(apply, state), [state, changes]);
  // Called when the save answered (which page was up then), then again if the page can't be refreshed.
  const ahead = (change: C) => () => {
    const at = latest.current;
    return () => setKept((k) => ({ sent: at, changes: k.sent === at ? [...k.changes, change] : [change] }));
  };
  return [shown, ahead];
}
