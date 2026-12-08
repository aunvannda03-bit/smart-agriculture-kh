import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, signIn, type Session, type TestCtx } from './helpers';
import { csvCell, fromMinor, toMinor } from '../src/modules/farm/routes';

let ctx: TestCtx;
let a: Session;
let b: Session;
beforeEach(async () => {
  ctx = await createTestApp();
  a = await signIn(ctx, '012345678');
  b = await signIn(ctx, '097 123 4567');
});
afterEach(async () => { await ctx.close(); });

const call = (s: Session, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: unknown) =>
  ctx.app.inject({ method, url: `/api/v1/me${path}`, headers: s.auth, ...(payload !== undefined ? { payload: payload as object } : {}) });

describe('money helpers', () => {
  it('stores riel whole and dollars as cents, without float drift', () => {
    expect(toMinor(1150, 'KHR')).toBe(1150);
    expect(toMinor(12.35, 'USD')).toBe(1235);
    expect(toMinor(0.1 + 0.2, 'USD')).toBe(30);
    expect(fromMinor(1235, 'USD')).toBe(12.35);
  });
  it('neutralises spreadsheet formulas and escapes CSV', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell('ជី, អ៊ុយរ៉េ')).toBe('"ជី, អ៊ុយរ៉េ"');
  });
});

describe('plots and crop cycles', () => {
  it('records a crop cycle on a plot and marks it harvested with a date', async () => {
    const plot = (await call(a, 'POST', '/plots', { name: 'ស្រែខាងកើត', areaHa: 1.2 })).json().plot;
    const created = await call(a, 'POST', '/crop-cycles', { plotId: plot.id, crop: 'rice', variety: 'Phka Rumduol', areaHa: 1.2, plantedOn: '2026-08-01', expectedHarvestOn: '2026-11-20' });
    expect(created.statusCode).toBe(201);
    const id = created.json().cycle.id;
    const harvested = await call(a, 'PATCH', `/crop-cycles/${id}`, { status: 'harvested', yieldKg: 4200 });
    expect(harvested.json().cycle).toMatchObject({ status: 'harvested', yieldKg: 4200 });
    expect(harvested.json().cycle.harvestedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('rejects a harvest date before planting', async () => {
    const r = await call(a, 'POST', '/crop-cycles', { crop: 'rice', plantedOn: '2026-08-01', expectedHarvestOn: '2026-07-01' });
    expect(r.statusCode).toBe(400);
  });

  it("cannot attach a record to another farmer's plot, or see their cycles", async () => {
    const plotB = (await call(b, 'POST', '/plots', { name: 'B field' })).json().plot;
    expect((await call(a, 'POST', '/crop-cycles', { plotId: plotB.id, crop: 'rice' })).json().error).toBe('invalid_reference');
    await call(b, 'POST', '/crop-cycles', { crop: 'maize' });
    expect((await call(a, 'GET', '/crop-cycles')).json().cycles).toHaveLength(0);
  });
});

describe('animal groups and events', () => {
  it('adjusts the head count for births, deaths and sales, and reverses on delete', async () => {
    const g = (await call(a, 'POST', '/animal-groups', { species: 'chicken', name: 'មាន់ស្រុក', headCount: 45 })).json().group;
    const birth = await call(a, 'POST', `/animal-groups/${g.id}/events`, { type: 'birth', eventDate: '2026-12-01', count: 10 });
    expect(birth.json().group.headCount).toBe(55);
    const death = await call(a, 'POST', `/animal-groups/${g.id}/events`, { type: 'mortality', eventDate: '2026-12-02', count: 3, details: 'ក្អក ហើយងាប់' });
    expect(death.json().group.headCount).toBe(52);
    const vacc = await call(a, 'POST', `/animal-groups/${g.id}/events`, { type: 'vaccination', eventDate: '2026-12-03', count: 52, details: 'Newcastle (by commune vet)' });
    expect(vacc.json().group.headCount).toBe(52); // vaccination does not change the count
    await call(a, 'DELETE', `/animal-events/${death.json().event.id}`);
    const groups = (await call(a, 'GET', '/animal-groups')).json().groups;
    expect(groups[0].headCount).toBe(55);
    expect((await call(a, 'GET', `/animal-groups/${g.id}/events`)).json().events).toHaveLength(2);
  });

  it('refuses to record more deaths or sales than the group has', async () => {
    const g = (await call(a, 'POST', '/animal-groups', { species: 'cattle', name: 'គោ', headCount: 3 })).json().group;
    const r = await call(a, 'POST', `/animal-groups/${g.id}/events`, { type: 'sale', eventDate: '2026-12-01', count: 4 });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('count_exceeds_group');
    expect((await call(a, 'POST', `/animal-groups/${g.id}/events`, { type: 'mortality', eventDate: '2026-12-01' })).json().error).toBe('count_required');
  });

  it("hides another farmer's animal events", async () => {
    const g = (await call(a, 'POST', '/animal-groups', { species: 'pig', name: 'ជ្រូក', headCount: 5 })).json().group;
    expect((await call(b, 'GET', `/animal-groups/${g.id}/events`)).statusCode).toBe(404);
    expect((await call(b, 'POST', `/animal-groups/${g.id}/events`, { type: 'note', eventDate: '2026-12-01' })).statusCode).toBe(404);
  });
});

describe('farm finance', () => {
  it('summarises income, expenses and profit per currency without converting', async () => {
    const cycle = (await call(a, 'POST', '/crop-cycles', { crop: 'rice' })).json().cycle;
    const add = (p: object) => call(a, 'POST', '/transactions', { occurredOn: '2026-11-10', ...p });
    expect((await add({ kind: 'expense', category: 'seed', amount: 300000, cropCycleId: cycle.id })).statusCode).toBe(201);
    await add({ kind: 'expense', category: 'fertilizer', amount: 450000, cropCycleId: cycle.id });
    await add({ kind: 'income', category: 'harvest_sale', amount: 4830000, cropCycleId: cycle.id });
    await add({ kind: 'expense', category: 'machinery', amount: 12.5, currency: 'USD' });
    const s = (await call(a, 'GET', '/finance/summary')).json();
    expect(s.totals.KHR).toEqual({ income: 4830000, expense: 750000, profit: 4080000 });
    expect(s.totals.USD).toEqual({ income: 0, expense: 12.5, profit: -12.5 });
    expect(s.byCycle.filter((r: { cropCycleId: string }) => r.cropCycleId === cycle.id)).toHaveLength(2);
  });

  it('filters by date range', async () => {
    await call(a, 'POST', '/transactions', { kind: 'expense', category: 'labor', amount: 100000, occurredOn: '2026-01-15' });
    await call(a, 'POST', '/transactions', { kind: 'expense', category: 'labor', amount: 200000, occurredOn: '2026-06-15' });
    const s = (await call(a, 'GET', '/finance/summary?from=2026-06-01&to=2026-06-30')).json();
    expect(s.totals.KHR.expense).toBe(200000);
  });

  it('rejects mismatched categories, zero amounts and foreign references', async () => {
    expect((await call(a, 'POST', '/transactions', { kind: 'income', category: 'seed', amount: 1, occurredOn: '2026-01-01' })).statusCode).toBe(400);
    expect((await call(a, 'POST', '/transactions', { kind: 'expense', category: 'seed', amount: 0, occurredOn: '2026-01-01' })).statusCode).toBe(400);
    const cycleB = (await call(b, 'POST', '/crop-cycles', { crop: 'rice' })).json().cycle;
    expect((await call(a, 'POST', '/transactions', { kind: 'expense', category: 'seed', amount: 1, occurredOn: '2026-01-01', cropCycleId: cycleB.id })).json().error).toBe('invalid_reference');
  });

  it('exports a safe CSV that only contains the farmer\'s own entries', async () => {
    await call(a, 'POST', '/transactions', { kind: 'expense', category: 'pesticide', amount: 80000, occurredOn: '2026-11-01', note: '=cmd|calc' });
    await call(b, 'POST', '/transactions', { kind: 'expense', category: 'seed', amount: 999, occurredOn: '2026-11-01' });
    const r = await call(a, 'GET', '/finance/export.csv');
    expect(r.headers['content-type']).toContain('text/csv');
    const lines = r.body.replace('﻿', '').trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("'=cmd|calc");
    expect(r.body).not.toContain('999');
  });

  it('includes farm records in the personal data export', async () => {
    await call(a, 'POST', '/transactions', { kind: 'income', category: 'harvest_sale', amount: 10.25, currency: 'USD', occurredOn: '2026-11-01' });
    const data = (await call(a, 'GET', '/export')).json();
    expect(data.transactions[0].amount).toBe(10.25);
    expect(data).toHaveProperty('cropCycles');
  });
});
