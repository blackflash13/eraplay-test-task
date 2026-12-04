CREATE TYPE "session_status" AS ENUM('choosing', 'awaiting_decision', 'generating', 'ended');--> statement-breakpoint
CREATE TABLE "leader_cache" (
	"normalized_name" text,
	"prompt_version" text,
	"payload" jsonb NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leader_cache_pkey" PRIMARY KEY("normalized_name","prompt_version")
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text,
	"window_start" timestamp with time zone,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rate_limits_pkey" PRIMARY KEY("key","window_start")
);
--> statement-breakpoint
CREATE TABLE "rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"session_id" uuid NOT NULL,
	"idx" integer NOT NULL,
	"scenario" jsonb NOT NULL,
	"decision" text,
	"consequence" jsonb,
	"request_id" uuid NOT NULL,
	"decision_request_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" text NOT NULL,
	"leader_input" text NOT NULL,
	"leader_name" text NOT NULL,
	"status" "session_status" DEFAULT 'choosing'::"session_status" NOT NULL,
	"turning_points" jsonb NOT NULL,
	"chosen_index" integer,
	"current_round" integer DEFAULT 0 NOT NULL,
	"max_rounds" integer DEFAULT 3 NOT NULL,
	"ending" jsonb,
	"pending_request_id" uuid,
	"locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "rounds_session_idx_uq" ON "rounds" ("session_id","idx");--> statement-breakpoint
CREATE UNIQUE INDEX "rounds_session_request_uq" ON "rounds" ("session_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rounds_session_decision_request_uq" ON "rounds" ("session_id","decision_request_id") WHERE "decision_request_id" is not null;--> statement-breakpoint
CREATE INDEX "sessions_owner_updated_idx" ON "sessions" ("owner_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_session_id_sessions_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE;