CREATE TABLE "assembly_sub_parts" (
	"system_id" uuid NOT NULL,
	"part_key" text NOT NULL,
	"code" text NOT NULL,
	CONSTRAINT "assembly_sub_parts_system_id_part_key_pk" PRIMARY KEY("system_id","part_key")
);
--> statement-breakpoint
ALTER TABLE "assembly_steps" ALTER COLUMN "system_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "assembly_steps" ADD COLUMN "robot_id" uuid;--> statement-breakpoint
ALTER TABLE "assembly_steps" ADD COLUMN "system_ref" uuid;--> statement-breakpoint
ALTER TABLE "assembly_subs" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "assembly_sub_parts" ADD CONSTRAINT "assembly_sub_parts_system_id_systems_id_fk" FOREIGN KEY ("system_id") REFERENCES "public"."systems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assembly_steps" ADD CONSTRAINT "assembly_steps_robot_id_robots_id_fk" FOREIGN KEY ("robot_id") REFERENCES "public"."robots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assembly_steps" ADD CONSTRAINT "assembly_steps_system_ref_systems_id_fk" FOREIGN KEY ("system_ref") REFERENCES "public"."systems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assembly_steps_robot_idx" ON "assembly_steps" USING btree ("robot_id","position");--> statement-breakpoint
ALTER TABLE "assembly_sub_parts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Sub-assemblies are made by the team now (Harel, 2026-12-20): every code a step already uses gets
-- a sub-assembly row, so no written step disappears. They start with no parts.
INSERT INTO "assembly_subs" ("system_id", "code", "name")
SELECT DISTINCT "system_id", "c", 'Sub-assembly ' || "c" || '0' FROM (
  SELECT "system_id", "sub_code" AS "c" FROM "assembly_steps" WHERE "sub_code" IS NOT NULL
  UNION SELECT "system_id", "sub_ref" FROM "assembly_steps" WHERE "kind" = 'sub' AND "sub_ref" IS NOT NULL
) "used"
WHERE "system_id" IS NOT NULL
ON CONFLICT DO NOTHING;
