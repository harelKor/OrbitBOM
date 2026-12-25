// A part's shape against an earlier one's, by its fingerprint (shape.ts). False when either is
// missing: nothing to say. Shop Fab's Changed warning and a scanned sticker both ask here.
export const shapeChanged = (was: string | null | undefined, now: string | null | undefined): boolean => !!was && !!now && was !== now;
