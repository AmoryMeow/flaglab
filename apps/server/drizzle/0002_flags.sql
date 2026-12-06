CREATE TABLE "flag_environments" (
	"flag_id" uuid NOT NULL,
	"environment_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"killed_at" timestamp with time zone,
	"default_outcome" jsonb NOT NULL,
	CONSTRAINT "flag_environments_pkey" PRIMARY KEY("flag_id","environment_id")
);
--> statement-breakpoint
CREATE TABLE "flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"owner" text,
	"type" text NOT NULL,
	"source" text NOT NULL,
	"variants" jsonb NOT NULL,
	"off_variant" text NOT NULL,
	"salt" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "flags_project_id_key_unique" UNIQUE("project_id","key"),
	CONSTRAINT "flags_type_check" CHECK ("flags"."type" IN ('boolean', 'string')),
	CONSTRAINT "flags_source_check" CHECK ("flags"."source" IN ('code', 'admin'))
);
--> statement-breakpoint
ALTER TABLE "flag_environments" ADD CONSTRAINT "flag_environments_flag_id_fkey" FOREIGN KEY ("flag_id") REFERENCES "public"."flags"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flag_environments" ADD CONSTRAINT "flag_environments_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "public"."environments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flags" ADD CONSTRAINT "flags_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "flag_environments_environment_id_idx" ON "flag_environments" USING btree ("environment_id");