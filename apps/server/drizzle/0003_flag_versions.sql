CREATE TABLE "flag_versions" (
	"flag_id" uuid NOT NULL,
	"environment_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"change" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "flag_versions_pkey" PRIMARY KEY("flag_id","environment_id","version")
);
--> statement-breakpoint
ALTER TABLE "flag_environments" ADD COLUMN "rules" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "flag_environments" ADD COLUMN "version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "environments" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "flag_versions" ADD CONSTRAINT "flag_versions_flag_environment_fkey" FOREIGN KEY ("flag_id","environment_id") REFERENCES "public"."flag_environments"("flag_id","environment_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Every flag has a published version. No flag has rules yet, and format version 1 covers the rest.
INSERT INTO "flag_versions" ("flag_id", "environment_id", "version", "change", "snapshot")
SELECT "state"."flag_id", "state"."environment_id", 1, 'create', jsonb_build_object(
	'key', "flag"."key",
	'type', "flag"."type",
	'variants', "flag"."variants",
	'offVariant', "flag"."off_variant",
	'salt', "flag"."salt",
	'enabled', "state"."enabled",
	'rules', "state"."rules",
	'defaultOutcome', "state"."default_outcome",
	'minFormatVersion', 1
)
FROM "flag_environments" AS "state"
JOIN "flags" AS "flag" ON "flag"."id" = "state"."flag_id";--> statement-breakpoint
UPDATE "flag_environments" SET "version" = 1;--> statement-breakpoint
-- Every publish raises the revision of its environment by 1, the ones above included.
UPDATE "environments" SET "revision" = (
	SELECT count(*) FROM "flag_versions" WHERE "flag_versions"."environment_id" = "environments"."id"
);
