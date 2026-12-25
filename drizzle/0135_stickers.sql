CREATE TABLE "stickers" (
	"code" text PRIMARY KEY NOT NULL,
	"part_id" uuid,
	"item_id" uuid,
	"name" text NOT NULL,
	"made" jsonb,
	"printed_at" timestamp with time zone,
	"printed_by" uuid,
	"copies" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stickers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "stickers" ADD CONSTRAINT "stickers_printed_by_members_id_fk" FOREIGN KEY ("printed_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stickers_part_uq" ON "stickers" USING btree ("part_id",("made"->>'at'));--> statement-breakpoint
CREATE UNIQUE INDEX "stickers_item_uq" ON "stickers" USING btree ("item_id");