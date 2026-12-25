CREATE TABLE "robot_issues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"robot_id" uuid NOT NULL,
	"system_id" uuid,
	"part_id" uuid,
	"part_key" text,
	"part_name" text,
	"part_code" text,
	"about" text NOT NULL,
	"kind" text DEFAULT 'broke' NOT NULL,
	"what" text DEFAULT '' NOT NULL,
	"photos" text[] DEFAULT '{}'::text[] NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"happened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"during" text,
	"event" text,
	"match" text,
	"state" text DEFAULT 'open' NOT NULL,
	"owner_id" uuid,
	"reported_by" uuid,
	"fixed_by" uuid,
	"fixed_at" timestamp with time zone,
	"closed_by" uuid,
	"closed_at" timestamp with time zone,
	"fix" text,
	"fix_part_id" uuid,
	"taken" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"out_count" integer DEFAULT 0 NOT NULL,
	"fix_batch" uuid,
	"cause_kind" text,
	"cause" text,
	"change" text,
	"lesson" text,
	"comment_id" uuid,
	"from_issue_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "robot_issues" ADD CONSTRAINT "robot_issues_robot_id_robots_id_fk" FOREIGN KEY ("robot_id") REFERENCES "public"."robots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "robot_issues" ADD CONSTRAINT "robot_issues_system_id_systems_id_fk" FOREIGN KEY ("system_id") REFERENCES "public"."systems"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "robot_issues" ADD CONSTRAINT "robot_issues_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "robot_issues" ADD CONSTRAINT "robot_issues_owner_id_members_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "robot_issues" ADD CONSTRAINT "robot_issues_reported_by_members_id_fk" FOREIGN KEY ("reported_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "robot_issues" ADD CONSTRAINT "robot_issues_fixed_by_members_id_fk" FOREIGN KEY ("fixed_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "robot_issues" ADD CONSTRAINT "robot_issues_closed_by_members_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "robot_issues" ADD CONSTRAINT "robot_issues_fix_part_id_parts_id_fk" FOREIGN KEY ("fix_part_id") REFERENCES "public"."parts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "robot_issues" ADD CONSTRAINT "robot_issues_comment_id_review_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."review_comments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "robot_issues" ADD CONSTRAINT "robot_issues_from_issue_id_robot_issues_id_fk" FOREIGN KEY ("from_issue_id") REFERENCES "public"."robot_issues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "robot_issues_robot_idx" ON "robot_issues" USING btree ("robot_id","created_at");--> statement-breakpoint
CREATE INDEX "robot_issues_part_idx" ON "robot_issues" USING btree ("part_id");--> statement-breakpoint
CREATE INDEX "robot_issues_fix_part_idx" ON "robot_issues" USING btree ("fix_part_id");--> statement-breakpoint
ALTER TABLE "robot_issues" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- The side menu's count and the Issues page are kept in memory until this counter moves (lib/data/cache.ts).
INSERT INTO "data_versions" ("name") VALUES ('robot_issues') ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "data_version" AFTER INSERT OR UPDATE OR DELETE ON "robot_issues" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "bump_data_version"();--> statement-breakpoint
CREATE TRIGGER "data_version_truncate" AFTER TRUNCATE ON "robot_issues" FOR EACH STATEMENT EXECUTE FUNCTION "bump_data_version"();
