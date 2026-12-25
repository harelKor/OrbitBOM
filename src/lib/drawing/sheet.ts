import "server-only";
import type { DrawingEdits } from "@/db/schema";
import { getObject } from "@/lib/storage/r2";
import { unpackBody } from "./bodyPack";
import { loadBody } from "./bodyStore";
import type { Body } from "./brep";
import { type ExtraView, extraViews, pictureKey } from "./extra";
import { applyEdits, layoutFor, turnViews } from "./layout";
import { lookWarning } from "./look";
import type { loadDrawing } from "./make";

// A saved drawing laid out on the server, where nothing is fetched by the picture itself: for the MCP
// tools' picture of it and a factory pack's PDF.

export type Loaded = NonNullable<Awaited<ReturnType<typeof loadDrawing>>>;

// The geometry kept with the drawing and its added views, angled ones as their pictures' own bytes.
export async function viewsOf(partId: string, edits: DrawingEdits, body: Body | null): Promise<ExtraView[]> {
  const extra = edits.extra ?? [];
  const pictures = await Promise.all(
    extra
      .filter((x) => x.pic)
      .map(async (x) => {
        const res = await getObject(pictureKey(partId, x.key)).catch(() => null);
        return [x.key, res ? `data:image/png;base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}` : null] as const;
      }),
  );
  return extraViews(body, extra, Object.fromEntries(pictures));
}
export const bodyOf = async (partId: string) => {
  const packed = await loadBody(partId).catch(() => null);
  return packed ? unpackBody(packed) : null;
};
export const sheetOf = (d: Loaded, edits: DrawingEdits, extras: ExtraView[]) => ({ ...turnViews(applyEdits(layoutFor(d.drawing.part, d.title, edits, extras), edits)), warning: lookWarning(edits) });

export async function drawnSheet(partId: string, d: Loaded) {
  const { edits } = d.drawing;
  return sheetOf(d, edits, await viewsOf(partId, edits, await bodyOf(partId)));
}
