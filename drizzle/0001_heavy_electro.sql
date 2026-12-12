ALTER TABLE "asset" ADD COLUMN "storage_provider" text DEFAULT 'db' NOT NULL;--> statement-breakpoint
ALTER TABLE "asset" ADD COLUMN "inline_content" text;