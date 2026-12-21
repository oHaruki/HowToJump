CREATE TABLE "level_history" (
	"user_id" integer NOT NULL,
	"scope" varchar(48) NOT NULL,
	"day" date NOT NULL,
	"exp" integer NOT NULL,
	"tier_order" integer,
	"progress" integer,
	CONSTRAINT "level_history_user_id_scope_day_pk" PRIMARY KEY("user_id","scope","day")
);
--> statement-breakpoint
CREATE TABLE "play_history" (
	"osu_score_id" bigint PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"entry_id" integer NOT NULL,
	"passed" boolean NOT NULL,
	"completion" double precision,
	"miss_count" integer NOT NULL,
	"accuracy" double precision,
	"max_combo" integer,
	"is_fc" boolean DEFAULT false NOT NULL,
	"is_perfect" boolean DEFAULT false NOT NULL,
	"mods" varchar(32) NOT NULL,
	"grade" varchar(8),
	"grade_rank" integer,
	"played_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_maps" ADD COLUMN "announced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "level_history" ADD CONSTRAINT "level_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "play_history" ADD CONSTRAINT "play_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "play_history" ADD CONSTRAINT "play_history_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "play_history_user_entry_idx" ON "play_history" USING btree ("user_id","entry_id","played_at");--> statement-breakpoint
CREATE INDEX "play_history_entry_played_idx" ON "play_history" USING btree ("entry_id","played_at");