import { formatCode, letterFor, parseCode, withText } from "./code";

// Names from a setup made in a Claude Code session (plan/claude-setup.md): each part says its
// section ("311", or "300" for a part in no group) and its words, and the numbers are counted here, in the order given,
// so a code can't be used twice. Numbers held by parts left out of the setup are passed over.

export type Sectioned = { id: string; section: string; words?: string | null };

export function assignCodes(entries: Sectioned[], all: { id: string; name: string }[], at: { year: string; system: number }): Map<string, string> {
  const own = new Map(all.map((p) => [p.id, p.name]));
  const given = new Set(entries.map((e) => e.id));
  const taken = new Set(all.flatMap((p) => {
    const c = given.has(p.id) ? null : parseCode(p.name);
    return c && c.year === at.year ? [`${c.system}${c.group}${c.sub}-${c.n}`] : [];
  }));
  const names = new Map<string, string>();
  for (const e of entries) {
    if (!/^[1-9]\d\d$/.test(e.section) || Number(e.section[0]) !== at.system) throw new Error(`"${e.section}" isn't a section of system ${at.system}00 (${own.get(e.id) ?? e.id}).`);
    if (names.has(e.id)) throw new Error(`${own.get(e.id) ?? e.id} is in the setup twice.`);
    let n = 1;
    while (taken.has(`${e.section}-${n}`)) n++;
    taken.add(`${e.section}-${n}`);
    const code = { team: "1690", year: at.year, system: at.system, group: Number(e.section[1]), sub: Number(e.section[2]), n };
    names.set(e.id, withText(formatCode({ ...code, letter: letterFor(own.get(e.id), code) }), e.words));
  }
  return names;
}
