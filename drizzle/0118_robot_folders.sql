CREATE TABLE "robot_folders" (
	"key" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "robot_folders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- The folders the panel had as a fixed list (Harel, 2026-12-17), in the same order.
INSERT INTO "robot_folders" ("key", "label", "position") VALUES ('rebuilt', 'ReBuilt', 0), ('practice', 'Practice', 1), ('old', 'Old', 2) ON CONFLICT DO NOTHING;--> statement-breakpoint
-- The shell keeps the list in memory until this counter moves (lib/data/cache.ts).
INSERT INTO "data_versions" ("name") VALUES ('robot_folders') ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "data_version" AFTER INSERT OR UPDATE OR DELETE ON "robot_folders" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "bump_data_version"();--> statement-breakpoint
CREATE TRIGGER "data_version_truncate" AFTER TRUNCATE ON "robot_folders" FOR EACH STATEMENT EXECUTE FUNCTION "bump_data_version"();
