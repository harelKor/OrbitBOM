CREATE TABLE "part_shapes" (
	"shape" text PRIMARY KEY NOT NULL,
	"reader" text NOT NULL,
	"size" real[] NOT NULL,
	"poses" jsonb NOT NULL,
	"skin" text NOT NULL,
	"mesh" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid,
	"way" text NOT NULL,
	"read" jsonb NOT NULL,
	"offered" jsonb NOT NULL,
	"picked" jsonb,
	"photo_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "part_shapes" ADD CONSTRAINT "part_shapes_created_by_members_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scans_created_idx" ON "scans" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "part_shapes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "scans" ENABLE ROW LEVEL SECURITY;
