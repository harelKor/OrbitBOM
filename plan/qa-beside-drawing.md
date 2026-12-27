# QA beside the drawing, and Claude's checklist lines

Status (2026-12-27): plan, waiting for Harel's go. Nothing here is built. A tappable mockup went with it.

Kept from before: every line must pass, a fail says how many pieces, lines come from the team's list, the
part's own and the drawing's marks, and approval goes only through the checklist.

## The QA window

- One screen: the drawing on top (phone) or on the left (computer), the list below or beside it, and
  the answer buttons always in the same place at the bottom.
- Lines are numbered in one run, "Look" lines first, then "Measure" lines. A line with a place on the sheet
  has its number there too. A tap on either opens the other; the sheet zooms to it and lights it up.
- Look: Pass or Fail, one tap, then the next open line opens. No "pass all".
- Measure: our own number pad on touch screens (the phone's keyboard would cover the drawing), a typed field and
  Enter on a computer. "next piece" adds another size. Inside the drawing's tolerance = passed. With no tolerance,
  within 0.2 mm = passed (Harel to confirm), further off asks Pass or Fail. Outside a written tolerance
  can't pass, as now.
- After a Fail: "finish now" or go on; then how many pieces, and the outcomes there are today.
- After Approve: the next part of that system waiting for QA opens.
- An uploaded or Onshape drawing shows in the same place without numbers; a part with no drawing shows its picture.

In code: `layout.ts` already knows where each dimension, note and hole sits (`dimFrame`, `noteBox`, `holes`), so a
pure `lib/qa/places.ts` maps a line to its box on the sheet. `loadPartQa` sends the sheet the lines were read
from (the shop's copy while a drawing is unlocked). `ZoomStage` gets a "show this box". `QaChecklist` keeps its
callers. Sandbox `/dev/qa`.

## Claude's lines

- Written by Claude in a session (`/qa-checklists <system>`, also the last step of `/setup-system`) or by a member's
  own Claude, through MCP: read a part's checklist with its drawing, what sits in its holes and earlier failed QAs;
  write a suggestion. No paid API: the server never calls Claude.
- A suggestion holds lines to add (words, looked at or measured, the place on the drawing, a one-sentence why)
  and lines to take off for this part (a team line or a drawing size), each with its why.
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
