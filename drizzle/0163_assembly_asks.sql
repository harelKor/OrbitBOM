CREATE TABLE "assembly_asks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"step_id" uuid NOT NULL,
	"shot_id" text NOT NULL,
	"kind" text NOT NULL,
	"member_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "assembly_steps" ADD COLUMN "next_guide" jsonb;--> statement-breakpoint
ALTER TABLE "assembly_steps" ADD COLUMN "drawn_of" jsonb;--> statement-breakpoint
ALTER TABLE "assembly_asks" ADD CONSTRAINT "assembly_asks_step_id_assembly_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."assembly_steps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assembly_asks" ADD CONSTRAINT "assembly_asks_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assembly_asks_step_idx" ON "assembly_asks" USING btree ("step_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assembly_asks_open_idx" ON "assembly_asks" USING btree ("step_id","shot_id","member_id") WHERE closed_at is null;--> statement-breakpoint
ALTER TABLE "assembly_asks" ENABLE ROW LEVEL SECURITY;
