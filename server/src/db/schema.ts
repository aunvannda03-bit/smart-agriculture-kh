import { sql } from 'drizzle-orm';
import {
  boolean, check, date, doublePrecision, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';

export const roleEnum = pgEnum('user_role', ['farmer', 'officer', 'moderator', 'admin', 'super_admin']);
export const userStatusEnum = pgEnum('user_status', ['active', 'suspended']);
export const consentTypeEnum = pgEnum('consent_type', ['terms_privacy', 'ai_personalization', 'location']);
export const taskCategoryEnum = pgEnum('task_category', ['crop', 'livestock', 'water', 'fish', 'custom']);
export const uploadPurposeEnum = pgEnum('upload_purpose', ['scan', 'chat', 'profile']);
export const recurrenceEnum = pgEnum('task_recurrence', ['none', 'daily', 'weekly']);

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable('users', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  phone: text('phone'), // E.164, e.g. +85512345678 — set for phone sign-in
  email: text('email'), // from Google; stored lower-case
  googleSub: text('google_sub'), // Google's stable account id (the identifier — not the email)
  displayName: text('display_name'),
  lang: text('lang').notNull().default('km'),
  role: roleEnum('role').notNull().default('farmer'),
  status: userStatusEnum('status').notNull().default('active'),
  isDemo: boolean('is_demo').notNull().default(false), // seeded demo accounts are flagged
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  ...timestamps,
}, (t) => [
  uniqueIndex('users_phone_uq').on(t.phone),
  uniqueIndex('users_email_uq').on(t.email),
  uniqueIndex('users_google_sub_uq').on(t.googleSub),
  index('users_role_idx').on(t.role),
  check('users_has_identity', sql`${t.phone} is not null or ${t.googleSub} is not null`),
]);

export const otpChallenges = pgTable('otp_challenges', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  phone: text('phone').notNull(),
  codeHash: text('code_hash').notNull(), // HMAC-SHA256 with server pepper; the code itself is never stored
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  attempts: integer('attempts').notNull().default(0),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('otp_phone_created_idx').on(t.phone, t.createdAt)]);

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  refreshHash: text('refresh_hash').notNull(), // SHA-256 of the opaque refresh token
  userAgent: text('user_agent'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('sessions_refresh_uq').on(t.refreshHash), index('sessions_user_idx').on(t.userId)]);

/** Farmer-provided facts only. AI suggestions and expert-verified data live in separate tables (later phases). */
export const farmerProfiles = pgTable('farmer_profiles', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  provinceCode: text('province_code'),
  district: text('district'),
  commune: text('commune'),
  village: text('village'),
  landAreaHa: doublePrecision('land_area_ha'),
  soilType: text('soil_type'),
  waterSources: jsonb('water_sources').$type<string[]>().notNull().default([]),
  farmingTypes: jsonb('farming_types').$type<string[]>().notNull().default([]),
  latitude: doublePrecision('latitude'), // stored only while location consent is granted
  longitude: doublePrecision('longitude'),
  ...timestamps,
}, (t) => [index('profiles_province_idx').on(t.provinceCode)]);

/** Append-only consent history. The current state is the latest row per (user, type). */
export const consents = pgTable('consents', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: consentTypeEnum('type').notNull(),
  granted: boolean('granted').notNull(),
  version: text('version').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('consents_user_type_idx').on(t.userId, t.type, t.createdAt)]);

export const farmTasks = pgTable('farm_tasks', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  category: taskCategoryEnum('category').notNull().default('custom'),
  dueDate: date('due_date'),
  dueTime: text('due_time'), // HH:MM local time
  recurrence: recurrenceEnum('recurrence').notNull().default('none'),
  cropCycleId: uuid('crop_cycle_id').references(() => cropCycles.id, { onDelete: 'set null' }), // lazily resolved
  notes: text('notes'),
  done: boolean('done').notNull().default(false),
  ...timestamps,
}, (t) => [index('tasks_user_due_idx').on(t.userId, t.dueDate)]);

export const uploads = pgTable('uploads', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  storageKey: text('storage_key').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  purpose: uploadPurposeEnum('purpose').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('uploads_user_idx').on(t.userId)]);

/** Administrative and security-relevant actions. Actor is kept null-safe so history survives account deletion. */
export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('audit_created_idx').on(t.createdAt), index('audit_actor_idx').on(t.actorId)]);

export type User = typeof users.$inferSelect;
export type Role = (typeof roleEnum.enumValues)[number];
export type ConsentType = (typeof consentTypeEnum.enumValues)[number];

/* ================= Phase 3A: farm records and finance ================= */
// All rows below are farmer-provided records. Every query is scoped by user_id.

export const cropCycleStatusEnum = pgEnum('crop_cycle_status', ['planned', 'growing', 'harvested', 'failed']);
export const speciesEnum = pgEnum('animal_species', ['cattle', 'buffalo', 'pig', 'chicken', 'duck', 'goose', 'goat', 'sheep', 'fish', 'shrimp', 'other']);
export const animalEventTypeEnum = pgEnum('animal_event_type', [
  'vaccination', 'treatment', 'illness', 'mortality', 'birth', 'purchase', 'sale', 'weight', 'feed', 'water_quality', 'note',
]);
export const txKindEnum = pgEnum('tx_kind', ['income', 'expense']);
export const txCategoryEnum = pgEnum('tx_category', [
  'seed', 'fertilizer', 'pesticide', 'labor', 'machinery', 'feed', 'veterinary', 'irrigation', 'transport', 'land', 'equipment', 'other_expense',
  'harvest_sale', 'livestock_sale', 'other_income',
]);
export const currencyEnum = pgEnum('currency', ['KHR', 'USD']);

export const plots = pgTable('plots', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  areaHa: doublePrecision('area_ha'),
  soilType: text('soil_type'),
  notes: text('notes'),
  ...timestamps,
}, (t) => [index('plots_user_idx').on(t.userId)]);

export const cropCycles = pgTable('crop_cycles', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  plotId: uuid('plot_id').references(() => plots.id, { onDelete: 'set null' }),
  crop: text('crop').notNull(),          // key such as 'rice' or the farmer's own words
  variety: text('variety'),
  areaHa: doublePrecision('area_ha'),
  status: cropCycleStatusEnum('status').notNull().default('growing'),
  plantedOn: date('planted_on'),
  expectedHarvestOn: date('expected_harvest_on'),
  harvestedOn: date('harvested_on'),
  yieldKg: doublePrecision('yield_kg'),
  notes: text('notes'),
  ...timestamps,
}, (t) => [index('cycles_user_status_idx').on(t.userId, t.status)]);

export const animalGroups = pgTable('animal_groups', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  species: speciesEnum('species').notNull(),
  name: text('name').notNull(),
  breed: text('breed'),
  headCount: integer('head_count').notNull().default(0), // animals, or fish/shrimp stocked
  pondAreaM2: doublePrecision('pond_area_m2'),           // aquaculture only
  startedOn: date('started_on'),
  active: boolean('active').notNull().default(true),
  notes: text('notes'),
  ...timestamps,
}, (t) => [index('groups_user_idx').on(t.userId), check('groups_count_nonneg', sql`${t.headCount} >= 0`)]);

export const animalEvents = pgTable('animal_events', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  groupId: uuid('group_id').notNull().references(() => animalGroups.id, { onDelete: 'cascade' }),
  type: animalEventTypeEnum('type').notNull(),
  eventDate: date('event_date').notNull(),
  count: integer('count'),               // animals affected (mortality, birth, purchase, sale, vaccination…)
  countChange: integer('count_change').notNull().default(0), // applied to head_count, kept for history
  quantity: doublePrecision('quantity'), // kg for weight/feed
  details: text('details'),              // the farmer's own words: product name, symptoms, readings
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('events_group_date_idx').on(t.groupId, t.eventDate)]);

export const transactions = pgTable('transactions', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: txKindEnum('kind').notNull(),
  category: txCategoryEnum('category').notNull(),
  // Whole riel, or US cents: integers avoid floating-point money errors. Currencies are never converted.
  amountMinor: integer('amount_minor').notNull(),
  currency: currencyEnum('currency').notNull().default('KHR'),
  occurredOn: date('occurred_on').notNull(),
  cropCycleId: uuid('crop_cycle_id').references(() => cropCycles.id, { onDelete: 'set null' }),
  animalGroupId: uuid('animal_group_id').references(() => animalGroups.id, { onDelete: 'set null' }),
  note: text('note'),
  ...timestamps,
}, (t) => [
  index('tx_user_date_idx').on(t.userId, t.occurredOn),
  check('tx_amount_positive', sql`${t.amountMinor} > 0`),
]);

/* ================= Phase 3B: water and soil ================= */
export const waterSourceTypeEnum = pgEnum('water_source_type', ['pond', 'well', 'canal', 'reservoir', 'river', 'rain_tank', 'other']);
export const equipmentTypeEnum = pgEnum('irrigation_equipment_type', ['pump', 'drip', 'sprinkler', 'hose', 'other']);

export const waterSources = pgTable('water_sources', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: waterSourceTypeEnum('type').notNull(),
  name: text('name').notNull(),
  capacityM3: doublePrecision('capacity_m3'),  // farmer's estimate
  notes: text('notes'),
  ...timestamps,
}, (t) => [index('water_sources_user_idx').on(t.userId)]);

export const irrigationEquipment = pgTable('irrigation_equipment', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: equipmentTypeEnum('type').notNull(),
  name: text('name').notNull(),
  flowM3PerHour: doublePrecision('flow_m3_per_hour'), // from the pump plate or the farmer's measurement
  power: text('power'),                               // e.g. "diesel 7 HP", "solar 1.5 kW"
  purchasedOn: date('purchased_on'),
  notes: text('notes'),
  ...timestamps,
}, (t) => [index('equipment_user_idx').on(t.userId)]);

export const irrigationLogs = pgTable('irrigation_logs', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  irrigatedOn: date('irrigated_on').notNull(),
  cropCycleId: uuid('crop_cycle_id').references(() => cropCycles.id, { onDelete: 'set null' }),
  sourceId: uuid('source_id').references(() => waterSources.id, { onDelete: 'set null' }),
  equipmentId: uuid('equipment_id').references(() => irrigationEquipment.id, { onDelete: 'set null' }),
  hours: doublePrecision('hours'),
  // Either entered directly or estimated as hours x pump flow; `volumeEstimated` records which.
  volumeM3: doublePrecision('volume_m3'),
  volumeEstimated: boolean('volume_estimated').notNull().default(false),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('irrigation_user_date_idx').on(t.userId, t.irrigatedOn)]);

/** Laboratory soil-test results as reported by the lab. The app interprets only pH and EC (standard classes). */
export const soilTests = pgTable('soil_tests', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  plotId: uuid('plot_id').references(() => plots.id, { onDelete: 'set null' }),
  cropCycleId: uuid('crop_cycle_id').references(() => cropCycles.id, { onDelete: 'set null' }),
  sampledOn: date('sampled_on').notNull(),
  lab: text('lab'),
  ph: doublePrecision('ph'),
  phMethod: text('ph_method'),               // e.g. 'water 1:1', 'water 1:2.5', 'CaCl2'
  ecDsM: doublePrecision('ec_ds_m'),
  ecMethod: text('ec_method'),               // 'saturated_paste' | '1:5' | other
  nitrogen: text('nitrogen'),                // kept as the lab wrote it, with units
  phosphorus: text('phosphorus'),
  potassium: text('potassium'),
  organicMatterPct: doublePrecision('organic_matter_pct'),
  texture: text('texture'),
  notes: text('notes'),
  ...timestamps,
}, (t) => [index('soil_user_date_idx').on(t.userId, t.sampledOn)]);
