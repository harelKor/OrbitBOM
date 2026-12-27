CREATE TABLE "part_qa_off" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"part_id" uuid NOT NULL,
	"line_key" text NOT NULL,
	"why" text NOT NULL,
	"ai_name" text NOT NULL,
	"shape_sig" text,
	"confirmed_at" timestamp with time zone,
	"put_back_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "part_qa_items" ADD COLUMN "place" jsonb;--> statement-breakpoint
ALTER TABLE "part_qa_items" ADD COLUMN "ai_name" text;--> statement-breakpoint
ALTER TABLE "part_qa_items" ADD COLUMN "why" text;--> statement-breakpoint
ALTER TABLE "part_qa_items" ADD COLUMN "shape_sig" text;--> statement-breakpoint
ALTER TABLE "part_qa_items" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "part_qa_off" ADD CONSTRAINT "part_qa_off_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "part_qa_off" ADD CONSTRAINT "part_qa_off_created_by_members_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "part_qa_off_part_line_idx" ON "part_qa_off" USING btree ("part_id","line_key");--> statement-breakpoint
ALTER TABLE "part_qa_off" ENABLE ROW LEVEL SECURITY;