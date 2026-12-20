ALTER TABLE "robots" ADD COLUMN "prototype_mains" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "systems" ADD COLUMN "prototype_main" text;