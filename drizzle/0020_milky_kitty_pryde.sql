ALTER TABLE "pg-drizzle_announcement" ADD COLUMN "scheduledAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pg-drizzle_announcement" ADD COLUMN "expiresAt" timestamp with time zone;