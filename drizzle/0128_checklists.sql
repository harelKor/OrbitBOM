CREATE TABLE "release_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"system_id" uuid NOT NULL,
	"version_id" uuid,
	"line" text NOT NULL,
	"member_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "release_checks_line_uq" UNIQUE NULLS NOT DISTINCT("system_id","version_id","line")
);
--> statement-breakpoint
ALTER TABLE "part_drawings" ADD COLUMN "checks_left" integer;--> statement-breakpoint
ALTER TABLE "release_checks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "release_checks" ADD CONSTRAINT "release_checks_system_id_systems_id_fk" FOREIGN KEY ("system_id") REFERENCES "public"."systems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_checks" ADD CONSTRAINT "release_checks_version_id_system_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."system_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_checks" ADD CONSTRAINT "release_checks_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- The team's QA lists by part type (Harel, 2026-12-22, from the season CAD briefing). Only 0121's
-- starter lines nobody edited are changed; a line the team wrote or edited stays as it is.
UPDATE "qa_checklist_items" q SET "text" = v.text, "measure" = v.measure, "rule" = v.rule::jsonb
FROM (VALUES
  ('No burrs or sharp edges', false, '{"type":"made"}', 'No burrs or sharp corners', false, '{"type":"made"}'),
  ('Every feature from the CAD is there', false, '{"type":"made"}', 'Every feature from the CAD is there', false, '{"type":"made","final":true}'),
  ('Holes in the right places and fit their screws / bearings', false, '{"type":"made","machines":["laser","cnc","hadasas","zivudim","beth-el","manual-mill"]}', 'Holes fit their screw or bearing', false, '{"kinds":["plate","tube"]}'),
  ('Plate thickness', true, '{"type":"made","categories":["aluminum-plates","polycarbonate","wood-composites"]}', 'Plate thickness', true, '{"kinds":["plate"]}'),
  ('Length', true, '{"type":"made","categories":["square-tubes","round-tubes","shafts"]}', 'Length', true, '{"kinds":["tube"]}'),
  ('Ends cut square', false, '{"type":"made","categories":["square-tubes","round-tubes","shafts"]}', 'Ends cut square', false, '{"kinds":["tube"]}'),
  ('Holes line up through both walls', false, '{"type":"made","categories":["square-tubes","round-tubes"]}', 'Holes line up through both walls', false, '{"kinds":["tube"]}'),
  ('Slides into its bearings and gears', false, '{"type":"made","categories":["shafts"]}', 'Goes into its bearings and gears', false, '{"kinds":["turned"]}'),
  ('Turned diameter', true, '{"type":"made","machines":["lathe"]}', 'Diameter of every step', true, '{"kinds":["turned"]}'),
  ('No warping or layer splits', false, '{"type":"made","machines":["3d-pcbway","3d-bambu","3d-markforged","3d-h2d","3d-aran"]}', 'No warping or layer splits', false, '{"kinds":["print"]}'),
  ('Supports fully removed', false, '{"type":"made","machines":["3d-pcbway","3d-bambu","3d-markforged","3d-h2d","3d-aran"]}', 'Supports fully removed', false, '{"kinds":["print"]}'),
  ('Holes and slots fit their parts', false, '{"type":"made","machines":["3d-pcbway","3d-bambu","3d-markforged","3d-h2d","3d-aran"]}', 'Fits tried with the other part', false, '{"kinds":["print"]}'),
  ('Right item and amount arrived', false, '{"type":"cots"}', 'Right item and amount', false, '{"kinds":["bought"]}'),
  ('Not damaged', false, '{"type":"cots"}', 'Not damaged', false, '{"kinds":["bought"]}'),
  ('Right tooth count and bore', false, '{"type":"cots","categories":["gears","pulleys","sprockets"]}', 'Tooth count, diameter and length', false, '{"kinds":["bought"],"categories":["gears","pulleys","sprockets"]}'),
  ('Right length and width', false, '{"type":"cots","categories":["belts"]}', 'Tooth count, length and width', false, '{"kinds":["bought"],"categories":["belts"]}')
) AS v(was, was_measure, was_rule, text, measure, rule)
WHERE q."text" = v.was AND q."measure" = v.was_measure AND q."rule" = v.was_rule::jsonb;--> statement-breakpoint
INSERT INTO "qa_checklist_items" ("text", "measure", "rule", "position")
SELECT v.text, v.measure, v.rule::jsonb, (SELECT coalesce(max("position"), -1) FROM "qa_checklist_items") + v.n
FROM (VALUES
  (1, 'Every size on the drawing', false, '{"type":"made","drawing":true}'),
  (2, 'All taps and countersinks are done', false, '{"kinds":["plate"],"final":true}'),
  (3, 'Length of every step', true, '{"kinds":["turned"]}'),
  (4, 'Taps in the ends', false, '{"kinds":["turned"],"final":true}')
) AS v(n, text, measure, rule)
WHERE NOT EXISTS (SELECT 1 FROM "qa_checklist_items" q WHERE q."text" = v.text)
ORDER BY v.n;
