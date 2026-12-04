ALTER TYPE "public"."stock_reason" ADD VALUE 'lent';--> statement-breakpoint
CREATE TABLE "lend_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lend_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"count" double precision NOT NULL,
	"variant_id" text,
	"returned_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team" text NOT NULL,
	"lent_on" date NOT NULL,
	"return_by" date,
	"note" text,
	"contact_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lend_items" ADD CONSTRAINT "lend_items_lend_id_lends_id_fk" FOREIGN KEY ("lend_id") REFERENCES "public"."lends"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lend_items" ADD CONSTRAINT "lend_items_item_id_inventory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lends" ADD CONSTRAINT "lends_contact_id_members_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lends" ADD CONSTRAINT "lends_created_by_members_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lend_items_lend_idx" ON "lend_items" USING btree ("lend_id");--> statement-breakpoint
CREATE INDEX "lend_items_item_idx" ON "lend_items" USING btree ("item_id");--> statement-breakpoint
ALTER TABLE "lends" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lend_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- The Lending page and the items' "lent" tags read them from the server's memory until one changes.
INSERT INTO "data_versions" ("name") VALUES ('lends'), ('lend_items') ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "data_version" AFTER INSERT OR UPDATE OR DELETE ON "lends" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "bump_data_version"();--> statement-breakpoint
CREATE TRIGGER "data_version_truncate" AFTER TRUNCATE ON "lends" FOR EACH STATEMENT EXECUTE FUNCTION "bump_data_version"();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "data_version" AFTER INSERT OR UPDATE OR DELETE ON "lend_items" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "bump_data_version"();--> statement-breakpoint
CREATE TRIGGER "data_version_truncate" AFTER TRUNCATE ON "lend_items" FOR EACH STATEMENT EXECUTE FUNCTION "bump_data_version"();
