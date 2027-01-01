ALTER TABLE "assembly_steps" ADD COLUMN "needs" uuid[];--> statement-breakpoint
ALTER TABLE "assembly_steps" ADD COLUMN "job" jsonb;