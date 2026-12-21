ALTER TABLE "members" ADD COLUMN "panel_epoch" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "panel_logins" ADD COLUMN "user_code" text;--> statement-breakpoint
ALTER TABLE "panel_logins" ADD CONSTRAINT "panel_logins_user_code_unique" UNIQUE("user_code");