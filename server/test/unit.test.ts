import { describe, expect, it } from 'vitest';
import { maskPhone, normalizeCambodianPhone } from '../src/lib/core';
import { can, canChangeRole, canManageUser } from '../src/lib/rbac';
import { sniffImage } from '../src/lib/services';
import { loadConfig } from '../src/config';
import { PROVINCE_CODES } from '../src/data/provinces';
import { PROVINCES } from '../../web/src/data/provinces';
import { PNG_1PX } from './helpers';

describe('Cambodian phone normalisation', () => {
  it.each([
    ['012 345 678', '+85512345678'],
    ['097-123-4567', '+855971234567'],
    ['+855 12 345 678', '+85512345678'],
    ['855 97 123 4567', '+855971234567'],
    ['+855 012 345 678', '+85512345678'],
    ['00855 12 345 678', '+85512345678'],
  ])('%s -> %s', (input, out) => expect(normalizeCambodianPhone(input)).toBe(out));

  it.each(['12345', '+66 81 234 5678', 'abc', '012 34', '0123456789012', ''])('rejects %s', (input) => {
    expect(normalizeCambodianPhone(input)).toBeNull();
  });

  it('masks numbers for logs and admin lists', () => expect(maskPhone('+85512345678')).toBe('+855 12 *** 678'));
});

describe('role-based permissions', () => {
  const farmer = { id: 'f', role: 'farmer' as const };
  const officer = { id: 'o', role: 'officer' as const };
  const admin = { id: 'a', role: 'admin' as const };
  const admin2 = { id: 'a2', role: 'admin' as const };
  const superAdmin = { id: 's', role: 'super_admin' as const };

  it('grants only self permissions to farmers', () => {
    expect(can('farmer', 'self:write')).toBe(true);
    expect(can('farmer', 'users:read')).toBe(false);
    expect(can('officer', 'cases:respond')).toBe(true);
    expect(can('moderator', 'users:manage')).toBe(false);
    expect(can('admin', 'audit:read')).toBe(true);
  });
  it('lets admins manage users strictly below them only', () => {
    expect(canChangeRole(admin, farmer, 'officer')).toBe(true);
    expect(canChangeRole(admin, farmer, 'admin')).toBe(false);        // cannot create peers
    expect(canChangeRole(admin, admin2, 'farmer')).toBe(false);       // cannot demote peers
    expect(canChangeRole(admin, superAdmin, 'farmer')).toBe(false);
    expect(canChangeRole(admin, admin, 'super_admin')).toBe(false);   // no self-escalation
    expect(canChangeRole(officer, farmer, 'farmer')).toBe(false);     // no permission at all
  });
  it('lets super admins manage anyone except themselves', () => {
    expect(canChangeRole(superAdmin, admin, 'super_admin')).toBe(true);
    expect(canChangeRole(superAdmin, superAdmin, 'farmer')).toBe(false);
    expect(canManageUser(superAdmin, admin)).toBe(true);
    expect(canManageUser(admin, admin2)).toBe(false);
  });
});

describe('image sniffing', () => {
  it('identifies PNG by magic bytes and rejects other content', () => {
    expect(sniffImage(PNG_1PX)?.mime).toBe('image/png');
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe('jpg');
    expect(sniffImage(Buffer.from('<svg onload="alert(1)">'))).toBeNull();
  });
});

describe('configuration guards', () => {
  const base = { JWT_SECRET: 'x'.repeat(32), OTP_PEPPER: 'y'.repeat(16), DATABASE_URL: 'postgres://x' };
  it('refuses the dev SMS provider in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', SMS_PROVIDER: 'dev' })).toThrow(/SMS_PROVIDER=dev/);
  });
  it('requires strong secrets', () => {
    expect(() => loadConfig({ ...base, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });
  it('allows a cross-site refresh cookie (Android app) only over HTTPS', () => {
    expect(() => loadConfig({ ...base, COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SAMESITE/);
    expect(loadConfig({ ...base, COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'true' }).COOKIE_SAMESITE).toBe('none');
  });
  it('checks the Firebase project ID format', () => {
    expect(() => loadConfig({ ...base, FIREBASE_PROJECT_ID: 'Not A Project' })).toThrow(/FIREBASE_PROJECT_ID/);
    expect(loadConfig({ ...base, FIREBASE_PROJECT_ID: 'khmerwrite-12345' }).FIREBASE_PROJECT_ID).toBe('khmerwrite-12345');
  });
  it('accepts a valid production config', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).SMS_PROVIDER).toBe('none');
  });
});

describe('reference data', () => {
  it('server province codes match the web app', () => {
    expect([...PROVINCE_CODES].sort()).toEqual(PROVINCES.map((p) => p.code).sort());
  });
});
