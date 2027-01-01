-- A 3D Printing batch's own printer, and the H2D's page folded into Bambu's (Harel, 2027-01-01): its
-- batches stay on the H2D, its parts are at "3d-bambu". History keeps the old id, which the app still reads.
ALTER TABLE "part_groups" ADD COLUMN "printer" text;--> statement-breakpoint
UPDATE "part_groups" SET "printer" = 'h2d', "machine" = '3d-bambu' WHERE "machine" = '3d-h2d';--> statement-breakpoint
UPDATE "parts" SET "process1" = '3d-bambu' WHERE "process1" = '3d-h2d';--> statement-breakpoint
UPDATE "parts" SET "added_processes" = replace("added_processes"::text, '"3d-h2d"', '"3d-bambu"')::jsonb WHERE "added_processes"::text LIKE '%"3d-h2d"%';--> statement-breakpoint
UPDATE "part_versions" SET "snapshot" = replace("snapshot"::text, '"3d-h2d"', '"3d-bambu"')::jsonb WHERE "snapshot"::text LIKE '%"3d-h2d"%';--> statement-breakpoint
UPDATE "part_reviews" SET "changes" = replace("changes"::text, '"3d-h2d"', '"3d-bambu"')::jsonb, "pending" = replace("pending"::text, '"3d-h2d"', '"3d-bambu"')::jsonb WHERE "changes"::text LIKE '%"3d-h2d"%' OR "pending"::text LIKE '%"3d-h2d"%';--> statement-breakpoint
UPDATE "qa_checklist_items" SET "rule" = jsonb_set("rule", '{machines}', (SELECT jsonb_agg(DISTINCT CASE WHEN m = '3d-h2d' THEN '3d-bambu' ELSE m END) FROM jsonb_array_elements_text("rule" -> 'machines') m)) WHERE "rule" -> 'machines' ? '3d-h2d';
