CREATE TABLE "fab_times" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid,
	"name" text NOT NULL,
	"machine" text NOT NULL,
	"stock" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"pieces" integer DEFAULT 0 NOT NULL,
	"work" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"minutes" real,
	"left_out" boolean DEFAULT false NOT NULL,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "fab_times" ADD CONSTRAINT "fab_times_group_id_part_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."part_groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fab_times_group_uq" ON "fab_times" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "fab_times_machine_idx" ON "fab_times" USING btree ("machine","finished_at");--> statement-breakpoint
ALTER TABLE "fab_times" ENABLE ROW LEVEL SECURITY;
