---
name: cad-comments
description: Write comments on OrbitParts' CAD page as Claude - a design review's findings, or a Slack talk or meeting summed up on the robot it is about. Use when Harel asks to "review the design and comment", "put this on the CAD page", "sum up the Slack talk on the robot", "comment as Claude", or when another task ends in something the CAD Team should see on the 3D model.
---

# Comment on the CAD page as Claude

Your comments show with Claude's name and picture, and "Asked by" whoever's session this is. The team answers them, sets
them On it / To check / Done and sees them in Design Reviews, like any member's.

In a session of this repo: `npm run cad -- call <tool> '<json>'` (a long one: `@file.json`). In a member's own Claude:
the OrbitParts connector's tools of the same names. No token on this PC: see `.claude/skills/setup-system/SKILL.md`.
No Onshape calls are made.

1. **Read first.** `list_robots`, `list_systems`, then `list_review_comments '{"robot_id":"..."}'`: what is already said
   isn't said again; answer in its thread with `reply_to_review_comment`. For a design review also `get_design_check`,
   `list_design_reviews`, and a system's 3D through `npm run cad -- read <system id>` and `picture`.
2. **Write.** `add_review_comments` takes up to 40 with one preview; `add_review_comment` one. `system_id` and `part_id`
   (from `find_parts`) put a comment where it belongs, and with a part it gets its tag in the 3D view by itself; `pin` is
   for a point elsewhere on it. No system: it's on the whole robot. While a Design Review is open there, they join it.
3. **Show the preview** to whoever asked and wait for their yes before sending the `confirm_token`.
4. A mistake: `edit_review_comment` (new `text`, or `delete`), only on what an AI wrote for the same member.

How to write:

- One matter per comment: what is wrong, where, what to do. Two or three plain sentences, for students. Hebrew when the
  talk was in Hebrew; part names stay in English.
- Only what you measured or read. A guess says it's a guess. Ten real findings beat forty small ones.
- A talk's summary is one comment on the whole robot: **Decided**, **Open**, who said they'd do what, and the link to
  the talk. A decision about one system also goes on that system, as one line.
- Everyone on the team reads it. Nothing from a private channel or a direct message unless whoever asked wants it there.
- `**bold**`, `- ` bullets and links show; headings show as bold; tables don't.
- `as_member: true` only for words a member dictated: then it's posted as theirs.
