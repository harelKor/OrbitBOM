ALTER TABLE "lends" ADD COLUMN "kind" text DEFAULT 'team' NOT NULL;--> statement-breakpoint
ALTER TABLE "stickers" ADD COLUMN "place_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "stickers_place_uq" ON "stickers" USING btree ("place_id");