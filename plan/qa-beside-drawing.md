# QA beside the drawing, and Claude's checklist lines

Status (2026-12-27): plan, waiting for Harel's go. Nothing here is built. A tappable mockup went with it.

Kept from before: every line must pass, a fail says how many pieces, lines come from the team's list, the
part's own and the drawing's marks, and approval goes only through the checklist.

## The QA window (Harel, 2026-12-27, after the first mockup)

- One screen: the drawing on top (phone) or on the left (computer), the checklist below or beside it.
- Every line has its own Fail and Pass, in any order. Not one line at a time, no number pad.
- No numbers on the drawing: what is checked is bold and coloured on the sheet itself (blue, then green or red
  once answered). Pressing a line lights its text and holes up, and on a phone zooms to them; pressing the
  text lights its line up. Nothing covers the drawing.
- What the machine cuts straight from the CAD isn't checked: no overall X and Y. A drawing brings thickness,
  sizes someone gave a tolerance, and fits. A length cut by hand (a tube, a shaft) and turned sizes stay.
- To confirm: sizes are Pass / Fail with the right size on the line, nothing typed. Today a measured line needs its size
  typed and one outside its written tolerance can't pass; both would go.
- Any Fail: how many pieces, then the outcomes there are today. Approve needs every line passed, then opens the next
  part of that system waiting for QA.
- An uploaded or Onshape drawing shows in the same place, not coloured; a part with no drawing shows its picture.

In code: `layout.ts` already knows where each dimension, note and hole sits (`dimFrame`, `noteBox`, `holes`), so a
pure `lib/qa/places.ts` maps a line to its box on the sheet. `loadPartQa` sends the sheet the lines were read
from (the shop's copy while a drawing is unlocked). `ZoomStage` gets a "show this box". `QaChecklist` keeps its
callers. Sandbox `/dev/qa`.

## Claude's lines

- Written by Claude in a session (`/qa-checklists <system>`, also the last step of `/setup-system`) or by a member's
  own Claude, through MCP: read a part's checklist with its drawing, what sits in its holes and earlier failed QAs;
  write a suggestion. No paid API: the server never calls Claude.
- A suggestion holds lines to add (words, the place on the drawing, a one-sentence why)
  and lines to take off for this part (a team line or a drawing size), each with its why.
- Never a size cut straight from the CAD. Lines are about what people do: taps, fits, burrs, assembly.
- It is a draft: it changes no QA until CAD (`review`) approves it, line by line or all at once, on the same
  screen as the QA. Reached from To Review and from the part's QA window, where a checker finds what nobody
  approved yet.
- A new shape or changed drawing after the suggestion marks it as older than the part.

In code: migration 0143. `part_qa_items` gets `place` (jsonb: a dimension or note id, or hole ids) and `why`; new
table `part_qa_plans` (one per part: the draft, who sent it, the shape it was written for, and the approved
`off` keys). The choices live on the part, never in the drawing's edits: a released part's drawing is locked. A spare
copy uses its part's.

## Order

1. The QA window with the drawing, on today's lines. 2. Suggestions: table, MCP tools, approval. 3. The skill with its
`knowledge/` notes. Each with its Hebrew, tutorials (`part-status`, `part-drawings`, `ai-review`) and tests.
