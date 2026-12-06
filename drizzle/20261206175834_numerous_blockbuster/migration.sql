ALTER TABLE "sessions" ADD COLUMN "rejected_request_id" uuid;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "rejected_nudge" text;