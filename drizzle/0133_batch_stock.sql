CREATE TABLE "batch_stock" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid,
	"robot_id" uuid,
	"item_id" uuid NOT NULL,
	"answer" text NOT NULL,
	"shared_with" uuid,
	"taken" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"kept" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"taken_share" double precision DEFAULT 0 NOT NULL,
	"kept_share" double precision DEFAULT 0 NOT NULL,
	"member_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"put_back_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "batch_stock" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "batch_stock" ADD CONSTRAINT "batch_stock_group_id_part_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."part_groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_stock" ADD CONSTRAINT "batch_stock_robot_id_robots_id_fk" FOREIGN KEY ("robot_id") REFERENCES "public"."robots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_stock" ADD CONSTRAINT "batch_stock_item_id_inventory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_stock" ADD CONSTRAINT "batch_stock_shared_with_batch_stock_id_fk" FOREIGN KEY ("shared_with") REFERENCES "public"."batch_stock"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_stock" ADD CONSTRAINT "batch_stock_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "batch_stock_item_idx" ON "batch_stock" USING btree ("item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "batch_stock_open_uq" ON "batch_stock" USING btree ("group_id") WHERE "batch_stock"."closed_at" is null and "batch_stock"."put_back_at" is null;--> statement-breakpoint
-- What batches took counts toward the season's need, kept in memory until this counter moves (lib/data/cache.ts).
INSERT INTO "data_versions" ("name") VALUES ('batch_stock') ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "data_version" AFTER INSERT OR UPDATE OR DELETE ON "batch_stock" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "bump_data_version"();--> statement-breakpoint
CREATE TRIGGER "data_version_truncate" AFTER TRUNCATE ON "batch_stock" FOR EACH STATEMENT EXECUTE FUNCTION "bump_data_version"();
