CREATE TABLE "onshape_usage_by" (
	"day" date NOT NULL,
	"member_id" uuid NOT NULL,
	"flow" text NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"background" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "onshape_usage_by_day_member_id_flow_pk" PRIMARY KEY("day","member_id","flow")
);
--> statement-breakpoint
ALTER TABLE "onshape_usage_by" ENABLE ROW LEVEL SECURITY;
