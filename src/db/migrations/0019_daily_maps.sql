CREATE TABLE "daily_maps" (
	"day" date PRIMARY KEY NOT NULL,
	"entry_id" integer NOT NULL,
	"by_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_maps" ADD CONSTRAINT "daily_maps_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_maps" ADD CONSTRAINT "daily_maps_by_id_users_id_fk" FOREIGN KEY ("by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "daily_maps_entry_idx" ON "daily_maps" USING btree ("entry_id");