CREATE TABLE "print_builds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"file_key" text NOT NULL,
	"bytes" integer NOT NULL,
	"printer" text NOT NULL,
	"plates" jsonb NOT NULL,
	"parts" jsonb NOT NULL,
	"note" text,
	"ai_name" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "print_builds_group_uq" UNIQUE("group_id")
);
--> statement-breakpoint
ALTER TABLE "print_builds" ADD CONSTRAINT "print_builds_group_id_part_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."part_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_builds" ADD CONSTRAINT "print_builds_created_by_members_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_builds" ENABLE ROW LEVEL SECURITY;
