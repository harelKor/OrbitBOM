CREATE TABLE "pit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"robot_id" uuid,
	"starts_on" date,
	"closed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pit_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"list" text NOT NULL,
	"section" text,
	"name" text NOT NULL,
	"amount" text,
	"box" text,
	"item_id" uuid,
	"part_id" uuid,
	"photo_path" text,
	"position" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pit_lines_part_uq" UNIQUE("event_id","part_id")
);
--> statement-breakpoint
CREATE TABLE "pit_ticks" (
	"line_id" uuid NOT NULL,
	"what" text NOT NULL,
	"member_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pit_ticks_line_id_what_pk" PRIMARY KEY("line_id","what")
);
--> statement-breakpoint
ALTER TABLE "pit_events" ADD CONSTRAINT "pit_events_robot_id_robots_id_fk" FOREIGN KEY ("robot_id") REFERENCES "public"."robots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pit_events" ADD CONSTRAINT "pit_events_created_by_members_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pit_lines" ADD CONSTRAINT "pit_lines_event_id_pit_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."pit_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pit_lines" ADD CONSTRAINT "pit_lines_item_id_inventory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pit_lines" ADD CONSTRAINT "pit_lines_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pit_lines" ADD CONSTRAINT "pit_lines_created_by_members_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pit_ticks" ADD CONSTRAINT "pit_ticks_line_id_pit_lines_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."pit_lines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pit_ticks" ADD CONSTRAINT "pit_ticks_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pit_lines_event_idx" ON "pit_lines" USING btree ("event_id","position");--> statement-breakpoint
CREATE INDEX "pit_lines_item_idx" ON "pit_lines" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "pit_lines_part_idx" ON "pit_lines" USING btree ("part_id");--> statement-breakpoint
ALTER TABLE "pit_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pit_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pit_ticks" ENABLE ROW LEVEL SECURITY;
