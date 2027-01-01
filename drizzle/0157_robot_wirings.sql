CREATE TABLE "robot_wirings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"robot_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"data" jsonb NOT NULL,
	"lines" jsonb NOT NULL,
	"model_key" text NOT NULL,
	"model_bytes" integer NOT NULL,
	"cad" jsonb NOT NULL,
	"note" text,
	"ai_name" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"shown_at" timestamp with time zone,
	CONSTRAINT "robot_wirings_seq_uq" UNIQUE("robot_id","seq")
);
--> statement-breakpoint
CREATE TABLE "wiring_ticks" (
	"robot_id" uuid NOT NULL,
	"key" text NOT NULL,
	"member_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wiring_ticks_robot_id_key_pk" PRIMARY KEY("robot_id","key")
);
--> statement-breakpoint
ALTER TABLE "robot_wirings" ADD CONSTRAINT "robot_wirings_robot_id_robots_id_fk" FOREIGN KEY ("robot_id") REFERENCES "public"."robots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "robot_wirings" ADD CONSTRAINT "robot_wirings_created_by_members_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wiring_ticks" ADD CONSTRAINT "wiring_ticks_robot_id_robots_id_fk" FOREIGN KEY ("robot_id") REFERENCES "public"."robots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wiring_ticks" ADD CONSTRAINT "wiring_ticks_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "robot_wirings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "wiring_ticks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "data_versions" ("name") VALUES ('robot_wirings') ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "data_version" AFTER INSERT OR UPDATE OR DELETE ON "robot_wirings" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "bump_data_version"();--> statement-breakpoint
CREATE TRIGGER "data_version_truncate" AFTER TRUNCATE ON "robot_wirings" FOR EACH STATEMENT EXECUTE FUNCTION "bump_data_version"();
