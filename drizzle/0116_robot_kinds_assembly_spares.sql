ALTER TABLE "parts" ADD COLUMN "assembly_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "in_robot" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "spare_qty" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "spare_of" uuid;--> statement-breakpoint
ALTER TABLE "robots" ADD COLUMN "kind" text DEFAULT 'robot_a' NOT NULL;--> statement-breakpoint
ALTER TABLE "robots" ADD COLUMN "phase" text DEFAULT 'fab' NOT NULL;--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_spare_of_parts_id_fk" FOREIGN KEY ("spare_of") REFERENCES "public"."parts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "parts_spare_of_idx" ON "parts" USING btree ("spare_of");--> statement-breakpoint
-- Robots in the Practice folder are Practice robots (Harel, 2026-12-13).
UPDATE "robots" SET "kind" = 'practice' WHERE "folder" = 'practice';
