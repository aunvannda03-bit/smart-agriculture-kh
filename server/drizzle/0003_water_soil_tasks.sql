CREATE TYPE "public"."irrigation_equipment_type" AS ENUM('pump', 'drip', 'sprinkler', 'hose', 'other');--> statement-breakpoint
CREATE TYPE "public"."task_recurrence" AS ENUM('none', 'daily', 'weekly');--> statement-breakpoint
CREATE TYPE "public"."water_source_type" AS ENUM('pond', 'well', 'canal', 'reservoir', 'river', 'rain_tank', 'other');--> statement-breakpoint
CREATE TABLE "irrigation_equipment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" "irrigation_equipment_type" NOT NULL,
	"name" text NOT NULL,
	"flow_m3_per_hour" double precision,
	"power" text,
	"purchased_on" date,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "irrigation_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"irrigated_on" date NOT NULL,
	"crop_cycle_id" uuid,
	"source_id" uuid,
	"equipment_id" uuid,
	"hours" double precision,
	"volume_m3" double precision,
	"volume_estimated" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "soil_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"plot_id" uuid,
	"crop_cycle_id" uuid,
	"sampled_on" date NOT NULL,
	"lab" text,
	"ph" double precision,
	"ph_method" text,
	"ec_ds_m" double precision,
	"ec_method" text,
	"nitrogen" text,
	"phosphorus" text,
	"potassium" text,
	"organic_matter_pct" double precision,
	"texture" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "water_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" "water_source_type" NOT NULL,
	"name" text NOT NULL,
	"capacity_m3" double precision,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "farm_tasks" ADD COLUMN "recurrence" "task_recurrence" DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "farm_tasks" ADD COLUMN "crop_cycle_id" uuid;--> statement-breakpoint
ALTER TABLE "farm_tasks" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "irrigation_equipment" ADD CONSTRAINT "irrigation_equipment_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "irrigation_logs" ADD CONSTRAINT "irrigation_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "irrigation_logs" ADD CONSTRAINT "irrigation_logs_crop_cycle_id_crop_cycles_id_fk" FOREIGN KEY ("crop_cycle_id") REFERENCES "public"."crop_cycles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "irrigation_logs" ADD CONSTRAINT "irrigation_logs_source_id_water_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."water_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "irrigation_logs" ADD CONSTRAINT "irrigation_logs_equipment_id_irrigation_equipment_id_fk" FOREIGN KEY ("equipment_id") REFERENCES "public"."irrigation_equipment"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "soil_tests" ADD CONSTRAINT "soil_tests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "soil_tests" ADD CONSTRAINT "soil_tests_plot_id_plots_id_fk" FOREIGN KEY ("plot_id") REFERENCES "public"."plots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "soil_tests" ADD CONSTRAINT "soil_tests_crop_cycle_id_crop_cycles_id_fk" FOREIGN KEY ("crop_cycle_id") REFERENCES "public"."crop_cycles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "water_sources" ADD CONSTRAINT "water_sources_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "equipment_user_idx" ON "irrigation_equipment" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "irrigation_user_date_idx" ON "irrigation_logs" USING btree ("user_id","irrigated_on");--> statement-breakpoint
CREATE INDEX "soil_user_date_idx" ON "soil_tests" USING btree ("user_id","sampled_on");--> statement-breakpoint
CREATE INDEX "water_sources_user_idx" ON "water_sources" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "farm_tasks" ADD CONSTRAINT "farm_tasks_crop_cycle_id_crop_cycles_id_fk" FOREIGN KEY ("crop_cycle_id") REFERENCES "public"."crop_cycles"("id") ON DELETE set null ON UPDATE no action;