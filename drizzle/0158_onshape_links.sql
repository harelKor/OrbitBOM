CREATE TABLE "onshape_links" (
	"did" text NOT NULL,
	"wid" text NOT NULL,
	"eid" text NOT NULL,
	"feature_id" text NOT NULL,
	"doc_name" text NOT NULL,
	"tab_name" text NOT NULL,
	"feature_name" text NOT NULL,
	"kind" text NOT NULL,
	"source_did" text NOT NULL,
	"source_eid" text NOT NULL,
	"source_version_id" text,
	"source_version_name" text,
	"parts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_by" uuid,
	CONSTRAINT "onshape_links_wid_eid_feature_id_pk" PRIMARY KEY("wid","eid","feature_id")
);
--> statement-breakpoint
ALTER TABLE "review_comments" ADD COLUMN "assigned_to" uuid;--> statement-breakpoint
ALTER TABLE "review_comments" ADD COLUMN "fixed_in" jsonb;--> statement-breakpoint
ALTER TABLE "onshape_links" ADD CONSTRAINT "onshape_links_seen_by_members_id_fk" FOREIGN KEY ("seen_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "onshape_links_source_idx" ON "onshape_links" USING btree ("source_did");--> statement-breakpoint
ALTER TABLE "review_comments" ADD CONSTRAINT "review_comments_assigned_to_members_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onshape_links" ENABLE ROW LEVEL SECURITY;
