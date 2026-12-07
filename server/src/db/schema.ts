import { sql } from 'drizzle-orm';
import {
  boolean, check, date, doublePrecision, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';

export const roleEnum = pgEnum('user_role', ['farmer', 'officer', 'moderator', 'admin', 'super_admin']);
export const userStatusEnum = pgEnum('user_status', ['active', 'suspended']);
export const consentTypeEnum = pgEnum('consent_type', ['terms_privacy', 'ai_personalization', 'location']);
export const taskCategoryEnum = pgEnum('task_category', ['crop', 'livestock', 'water', 'fish', 'custom']);
export const uploadPurposeEnum = pgEnum('upload_purpose', ['scan', 'chat', 'profile']);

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
