import assert from 'node:assert/strict';
import { test } from 'vitest';
import source from '../data/service-usage.json';
import { cleanUsage, isDate } from './clean';
import { buildDashboard } from './usage';

test('reports the expected row, service, and cleanup counts for the supplied snapshot', () => {
  const { rows, quality } = cleanUsage(source);
  assert.equal(rows.length, 240);
  assert.equal(new Set(rows.map(row => row.service)).size, 8);
  assert.deepEqual(quality, {
    duplicates: 1, normalizedServices: 1, missingLatency: 2, excludedCosts: 1, invalidRows: 0, suspectedMislabels: 1
  });
  const { summary } = buildDashboard(rows, { service: '', from: rows[0].date, to: rows[rows.length - 1].date });
  assert.equal(summary.requests, 44_817_354);
  assert.equal(summary.errors, 168_255);
  assert.equal(summary.cost, 16_860.28);
});

test('uses inclusive filters and weights the error rate by requests', () => {
  const { rows } = cleanUsage(source);
  const report = buildDashboard(rows, { service: 'search', from: '2026-10-08', to: '2026-10-09' });
  assert.deepEqual(report.daily.map(row => row.date), ['2026-10-08', '2026-10-09']);
  assert.ok(report.rows.every(row => row.service === 'search'));
  const [first, second] = report.rows;
  assert.equal(report.summary.errorRate, (first.errors + second.errors) / (first.requests + second.requests));
  assert.equal(report.summary.cost, first.cost_usd);
  assert.equal(report.summary.missingCosts, 1);
  assert.equal(report.attention.alerts[0].service, 'search');
});

test('keeps the snapshot comparison fixed when the date range changes', () => {
  const { rows } = cleanUsage(source);
  const filters = { service: 'search', from: '2026-10-01', to: '2026-10-30' };
  const { attention } = buildDashboard(rows, filters);
  const early = buildDashboard(rows, { ...filters, to: '2026-10-01' });
  assert.deepEqual(early.attention, attention);
  assert.equal(early.services[0].avgP95Ms, 225);
  assert.equal(early.daily.length, 1);
  assert.equal(attention.previousWeekEnd, '2026-10-23');
  assert.equal(attention.latestWeekEnd, '2026-10-30');
  assert.equal(attention.comparable, 1);
  assert.equal(attention.alerts[0].service, 'search');
  assert.equal((attention.alerts[0].previousRate * 100).toFixed(2), '0.84');
  assert.equal((attention.alerts[0].latestRate * 100).toFixed(2), '2.70');
  assert.equal((attention.alerts[0].change * 100).toFixed(2), '1.85');
  assert.equal(attention.alerts[0].previousAvgP95Ms?.toFixed(0), '331');
  assert.equal(attention.alerts[0].latestAvgP95Ms?.toFixed(0), '1059');
  assert.deepEqual(buildDashboard(rows, { ...filters, service: 'ledger' }).attention.alerts, []);
  const incomplete = rows.filter(row => row.service !== 'search' || row.date !== '2026-10-17');
  assert.equal(buildDashboard(incomplete, filters).attention.comparable, 0);
});

test('averages observed p95 values, includes zero, and leaves missing days unknown', () => {
  const rows = [
    { ...source[0], date: '2026-10-01', p95_ms: 100 },
    { ...source[0], date: '2026-10-02', p95_ms: null },
    { ...source[0], date: '2026-10-03', p95_ms: 0 },
  ];
  const filters = { service: '', from: '2026-10-01', to: '2026-10-03' };
  const report = buildDashboard(rows, filters);
  assert.equal(report.services[0].avgP95Ms, 50);
  assert.deepEqual(report.daily.map(row => row.avgP95Ms), [100, null, 0]);
  const missing = buildDashboard(rows, { ...filters, from: '2026-10-02', to: '2026-10-02' });
  assert.equal(missing.services[0].avgP95Ms, null);
});

test('returns unknown cost and error rate for a range without observations', () => {
  const result = buildDashboard([], { service: '', from: '2026-10-17', to: '2026-10-30' });
  assert.deepEqual(result.summary, { requests: 0, errors: 0, errorRate: null, avgP95Ms: null, cost: null, missingCosts: 0 });
  assert.deepEqual(result.daily, []);
  assert.equal(isDate('2026-02-30'), false);
  assert.equal(isDate('2024-02-29'), true);
});
