CREATE TYPE "public"."animal_event_type" AS ENUM('vaccination', 'treatment', 'illness', 'mortality', 'birth', 'purchase', 'sale', 'weight', 'feed', 'water_quality', 'note');--> statement-breakpoint
CREATE TYPE "public"."crop_cycle_status" AS ENUM('planned', 'growing', 'harvested', 'failed');--> statement-breakpoint
CREATE TYPE "public"."currency" AS ENUM('KHR', 'USD');--> statement-breakpoint
CREATE TYPE "public"."animal_species" AS ENUM('cattle', 'buffalo', 'pig', 'chicken', 'duck', 'goose', 'goat', 'sheep', 'fish', 'shrimp', 'other');--> statement-breakpoint
CREATE TYPE "public"."tx_category" AS ENUM('seed', 'fertilizer', 'pesticide', 'labor', 'machinery', 'feed', 'veterinary', 'irrigation', 'transport', 'land', 'equipment', 'other_expense', 'harvest_sale', 'livestock_sale', 'other_income');--> statement-breakpoint
CREATE TYPE "public"."tx_kind" AS ENUM('income', 'expense');--> statement-breakpoint
CREATE TABLE "animal_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"type" "animal_event_type" NOT NULL,
	"event_date" date NOT NULL,
	"count" integer,
	"count_change" integer DEFAULT 0 NOT NULL,
	"quantity" double precision,
	"details" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "animal_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"species" "animal_species" NOT NULL,
	"name" text NOT NULL,
	"breed" text,
	"head_count" integer DEFAULT 0 NOT NULL,
	"pond_area_m2" double precision,
	"started_on" date,
	"active" boolean DEFAULT true NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "groups_count_nonneg" CHECK ("animal_groups"."head_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "crop_cycles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"plot_id" uuid,
	"crop" text NOT NULL,
	"variety" text,
	"area_ha" double precision,
	"status" "crop_cycle_status" DEFAULT 'growing' NOT NULL,
	"planted_on" date,
	"expected_harvest_on" date,
	"harvested_on" date,
	"yield_kg" double precision,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"area_ha" double precision,
	"soil_type" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "tx_kind" NOT NULL,
	"category" "tx_category" NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" "currency" DEFAULT 'KHR' NOT NULL,
	"occurred_on" date NOT NULL,
	"crop_cycle_id" uuid,
	"animal_group_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tx_amount_positive" CHECK ("transactions"."amount_minor" > 0)
);
--> statement-breakpoint
ALTER TABLE "animal_events" ADD CONSTRAINT "animal_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "animal_events" ADD CONSTRAINT "animal_events_group_id_animal_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."animal_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "animal_groups" ADD CONSTRAINT "animal_groups_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crop_cycles" ADD CONSTRAINT "crop_cycles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crop_cycles" ADD CONSTRAINT "crop_cycles_plot_id_plots_id_fk" FOREIGN KEY ("plot_id") REFERENCES "public"."plots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plots" ADD CONSTRAINT "plots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_crop_cycle_id_crop_cycles_id_fk" FOREIGN KEY ("crop_cycle_id") REFERENCES "public"."crop_cycles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_animal_group_id_animal_groups_id_fk" FOREIGN KEY ("animal_group_id") REFERENCES "public"."animal_groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_group_date_idx" ON "animal_events" USING btree ("group_id","event_date");--> statement-breakpoint
CREATE INDEX "groups_user_idx" ON "animal_groups" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "cycles_user_status_idx" ON "crop_cycles" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "plots_user_idx" ON "plots" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tx_user_date_idx" ON "transactions" USING btree ("user_id","occurred_on");