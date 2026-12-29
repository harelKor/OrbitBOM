CREATE TABLE "part_looks" (
	"shape" text PRIMARY KEY NOT NULL,
	"eye" text NOT NULL,
	"looks" text NOT NULL,
	"size" real[] NOT NULL,
	"learned" text[] DEFAULT '{}' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "part_looks" ADD CONSTRAINT "part_looks_created_by_members_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "part_looks" ENABLE ROW LEVEL SECURITY;
