CREATE TABLE "project_access" (
	"member_id" uuid NOT NULL,
	"robot_id" uuid NOT NULL,
	"granted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_access_member_id_robot_id_pk" PRIMARY KEY("member_id","robot_id")
);
--> statement-breakpoint
ALTER TABLE "project_access" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "robots" ADD COLUMN "build_team" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "project_access" ADD CONSTRAINT "project_access_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_access" ADD CONSTRAINT "project_access_robot_id_robots_id_fk" FOREIGN KEY ("robot_id") REFERENCES "public"."robots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- The shell keeps a member's access in memory until this counter moves (lib/data/cache.ts).
INSERT INTO "data_versions" ("name") VALUES ('project_access') ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "data_version" AFTER INSERT OR UPDATE OR DELETE ON "project_access" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "bump_data_version"();--> statement-breakpoint
CREATE TRIGGER "data_version_truncate" AFTER TRUNCATE ON "project_access" FOR EACH STATEMENT EXECUTE FUNCTION "bump_data_version"();
