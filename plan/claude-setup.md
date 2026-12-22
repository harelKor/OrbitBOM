# Claude sets up new systems (2026-12-22)

Harel's ask: instead of only the app's own rules (Suggest, Suggest setup), Claude groups, names and
picks materials for a new system, understanding the CAD and the strength each part needs, and gets
better every time. Harel does it, in a Claude Code session in this repo, about five times a
season; members approve in To Review as always.

- **Skill:** `.claude/skills/setup-system/` (`/setup-system 300`): the steps, plus `knowledge/`, the
  notes it reads first and adds to after each review. That is the learning: files, not training.
- **CAD reader:** `npm run cad` (`scripts/cad/`). Gets the kept 3D model through the MCP tool
  `get_system_model` (no Onshape calls, no database access) and works out neighbours, screws, Suggest's draft,
  holes and what sits in them, weakest cuts (`src/lib/check/section.ts`) and plate stress with the
  app's own code. Draws PNGs itself (`draw.ts`). Files go to `cad-work/` (not in git).
- **Writing:** `set_up_parts`, which now takes `name` too, so one approve / reject covers name,
  material and process. Codes are counted by `src/lib/naming/assign.ts`; two parts can't get one code.
- **Sign-in:** the member's own MCP token in `~/.orbitparts/token`.

Decided against: an in-app button (needs the paid API), and running on every sync (codes end up on
drawings and in Onshape, and early syncs change a lot).

The app's Suggest stays: it's Claude's first draft and works without Claude.
