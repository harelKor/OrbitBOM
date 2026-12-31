CREATE TABLE "prototype_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"system_id" uuid NOT NULL,
	"question" text NOT NULL,
	"changed" text,
	"result" text,
	"verdict" text,
	"photo_key" text,
	"member_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "systems" ADD COLUMN "retired" jsonb;--> statement-breakpoint
ALTER TABLE "prototype_tests" ADD CONSTRAINT "prototype_tests_system_id_systems_id_fk" FOREIGN KEY ("system_id") REFERENCES "public"."systems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prototype_tests" ADD CONSTRAINT "prototype_tests_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prototype_tests_system_idx" ON "prototype_tests" USING btree ("system_id","created_at");--> statement-breakpoint
ALTER TABLE "prototype_tests" ENABLE ROW LEVEL SECURITY;
