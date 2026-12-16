CREATE TABLE "app_errors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"digest" text,
	"message" text NOT NULL,
	"path" text,
	"method" text,
	"kind" text
);
--> statement-breakpoint
ALTER TABLE "inventory_conditions" ADD COLUMN "is_new" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "app_errors_at_idx" ON "app_errors" USING btree ("at");--> statement-breakpoint
ALTER TABLE "app_errors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- The New condition by flag (audit 2026-11-25, SET-1): today's is the one labelled New.
UPDATE "inventory_conditions" SET "is_new" = true WHERE lower(trim("label")) = 'new';
