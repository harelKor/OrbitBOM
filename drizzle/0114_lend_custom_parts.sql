ALTER TABLE "lend_items" ALTER COLUMN "item_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "lend_items" ADD COLUMN "name" text;