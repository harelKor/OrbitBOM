ALTER TABLE "parts" ADD COLUMN "pushed_name" text;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "bump_declined_sig" text;--> statement-breakpoint
ALTER TABLE "systems" ADD COLUMN "number" integer;