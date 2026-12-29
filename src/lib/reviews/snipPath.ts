// Where a snip's picture is kept: under the member who took it, so a comment only takes a picture of
// its writer's own.
export const newSnipPath = (memberId: string, id: string, ext: "jpg" | "png") => `review-snips/${memberId}/${id}.${ext}`;

const SNIP_PATH = /^review-snips\/(?:([0-9a-f-]{36})\/)?[0-9a-f-]{36}\.(?:jpg|png)$/;

// Whether this member may put it on a comment. A picture from before 2026-12-28 has no member in its path.
export function maySnip(path: unknown, memberId: string): path is string {
  const m = typeof path === "string" ? SNIP_PATH.exec(path) : null;
  return !!m && (m[1] === undefined || m[1] === memberId);
}
