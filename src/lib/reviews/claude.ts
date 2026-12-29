// Comments written by Claude (Harel, 2026-12-29): any Claude session comments through the MCP tools
// like a member does, for a design review, a summary of a Slack talk and so on, and shows as Claude
// with a picture of its own. The member whose session it was is kept as the author, so they can edit
// or delete it. Another AI shows by the name it gave.
export function aiAuthor(aiName: string): { name: string; avatar: string | null } {
  return /claude/i.test(aiName) ? { name: "Claude", avatar: "/claude.svg" } : { name: aiName, avatar: null };
}

// It may be a whole summary, so longer than a member's.
export const MAX_AI_BODY = 5000;

export type TextPiece = { text: string; bold?: boolean; href?: string };

// What an AI writes, as lines of pieces: **bold**, "# headings" (bold too), "- " bullets, and web
// addresses. Nothing else of Markdown; the rest stays as typed.
export function textLines(body: string): TextPiece[][] {
  return body.split("\n").map((raw) => {
    const heading = raw.match(/^#{1,4}\s+(.*)$/);
    const line = heading ? `**${heading[1].replaceAll("**", "")}**` : raw.replace(/^(\s*)[-*]\s+/, "$1• ");
    const out: TextPiece[] = [];
    for (const [i, part] of line.split(/\*\*(?=\S)(.+?)(?<=\S)\*\*/).entries()) {
      const bold = i % 2 === 1;
      let at = 0;
      for (const m of part.matchAll(/https?:\/\/[^\s<>"]+/g)) {
        const url = m[0].replace(/[.,;:!?)\]}'*]+$/, "");
        if (m.index > at) out.push({ text: part.slice(at, m.index), bold });
        out.push({ text: url, bold, href: url });
        at = m.index + url.length;
      }
      if (at < part.length) out.push({ text: part.slice(at), bold });
    }
    return out;
  });
}
