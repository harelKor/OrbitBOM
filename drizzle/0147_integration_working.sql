CREATE TABLE "assembly_working" (
	"step_id" uuid PRIMARY KEY NOT NULL,
	"member_id" uuid NOT NULL,
	"since" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "robot_versions" ADD COLUMN "numbers" jsonb;--> statement-breakpoint
ALTER TABLE "assembly_working" ADD CONSTRAINT "assembly_working_step_id_assembly_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."assembly_steps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assembly_working" ADD CONSTRAINT "assembly_working_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assembly_working" ENABLE ROW LEVEL SECURITY;
