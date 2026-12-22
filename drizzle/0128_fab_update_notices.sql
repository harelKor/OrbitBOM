ALTER TABLE "part_releases" ADD COLUMN "via" text;--> statement-breakpoint
ALTER TABLE "part_releases" ADD COLUMN "dismissed_by" uuid[] DEFAULT '{}'::uuid[] NOT NULL;