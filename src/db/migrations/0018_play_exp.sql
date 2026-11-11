DROP INDEX "sync_runs_user_idx";--> statement-breakpoint
ALTER TABLE "scores" ADD COLUMN "exp" double precision;--> statement-breakpoint
CREATE INDEX "scores_worth_idx" ON "scores" USING btree ("exp" DESC NULLS LAST,"miss_count","id");--> statement-breakpoint
CREATE INDEX "sync_runs_started_idx" ON "sync_runs" USING btree ("started_at");