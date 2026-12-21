"use client";

import { Suspense, lazy, type ComponentProps } from "react";
import { Dialog } from "@/components/Dialog";

// The drawing editor (with three.js under Add view) loads when it opens, not with every page that
// shows a part card or a drawing (audit 2026-11-25 X-5: it put three.js on To Fab and the BOM pages).
const DrawingEditor = lazy(() => import("./DrawingEditor").then((m) => ({ default: m.DrawingEditor })));

export function LazyDrawingEditor(props: ComponentProps<typeof DrawingEditor>) {
  return (
    <Suspense
      fallback={
        <Dialog open onClose={props.onClose} title="Drawing" compact>
          <p className="py-8 text-center text-sm text-muted">Loading the editor…</p>
        </Dialog>
      }
    >
      <DrawingEditor {...props} />
    </Suspense>
  );
}
