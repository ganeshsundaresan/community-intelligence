ALTER TABLE "platform_settings" ADD COLUMN "reddit_access_token" text;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "reddit_refresh_token" text;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "reddit_token_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "reddit_username" text;