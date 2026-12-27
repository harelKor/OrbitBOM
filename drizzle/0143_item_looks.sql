CREATE TABLE "item_looks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"source" text NOT NULL,
	"picture" text,
	"looks" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "item_looks" ADD CONSTRAINT "item_looks_item_id_inventory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_looks" ADD CONSTRAINT "item_looks_created_by_members_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_looks_item_idx" ON "item_looks" USING btree ("item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "item_looks_picture_uq" ON "item_looks" USING btree ("item_id") WHERE source = 'picture';--> statement-breakpoint
ALTER TABLE "item_looks" ENABLE ROW LEVEL SECURITY;