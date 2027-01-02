CREATE TABLE "find_plays" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"day" date NOT NULL,
	"answers" jsonb NOT NULL,
	"points" integer NOT NULL,
	"out_of" integer NOT NULL,
	"seconds" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "photo_key" text;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "google_picture" text;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "status_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "find_plays" ADD CONSTRAINT "find_plays_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "find_plays_member_day_uq" ON "find_plays" USING btree ("member_id","day");--> statement-breakpoint
CREATE INDEX "find_plays_day_idx" ON "find_plays" USING btree ("day");
--> statement-breakpoint
ALTER TABLE "find_plays" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- When each part's status last changed, as near as its history says: its newest status or count change.
UPDATE "parts" p SET "status_at" = h.at FROM (
  SELECT part_id, max(at) AS at FROM "part_history"
  WHERE field IN ('designState', 'donePreprocess', 'doneProcess1', 'doneProcess2', 'addedProcesses', 'qaHeld', 'cotsQa')
  GROUP BY part_id
) h WHERE h.part_id = p.id;
