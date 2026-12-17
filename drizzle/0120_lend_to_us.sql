ALTER TYPE "public"."stock_reason" ADD VALUE 'borrowed';--> statement-breakpoint
ALTER TYPE "public"."stock_reason" ADD VALUE 'gave_back';--> statement-breakpoint
ALTER TABLE "lend_items" ADD COLUMN "made_for_it" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "lends" ADD COLUMN "direction" text DEFAULT 'out' NOT NULL;