import assert from 'node:assert/strict';
import { test } from 'vitest';
import source from '../service-usage.json';
import { cleanUsage, isDate } from './clean';
import { buildDashboard } from './usage';

test('reports the expected row, service, and cleanup counts for the supplied snapshot', () => {
  const { rows, quality } = cleanUsage(source);
  assert.equal(rows.length, 240);
  assert.equal(new Set(rows.map(row => row.service)).size, 8);
  assert.deepEqual(quality, {
    duplicates: 1, normalizedServices: 1, missingLatency: 2, excludedCosts: 1, invalidRows: 0, suspectedMislabels: 1
  });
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
  assert.deepEqual(report.attention, { comparable: 0, alerts: [] });
});

test('flags search using two complete weeks and ignores an incomplete comparison', () => {
  const { rows } = cleanUsage(source);
  const filters = { service: 'search', from: '2026-10-17', to: '2026-10-30' };
  const { attention } = buildDashboard(rows, filters);
  assert.equal(attention.comparable, 1);
  assert.equal(attention.alerts[0].service, 'search');
  assert.equal((attention.alerts[0].change * 100).toFixed(2), '1.85');
  const incomplete = rows.filter(row => row.service !== 'search' || row.date !== '2026-10-17');
  assert.equal(buildDashboard(incomplete, filters).attention.comparable, 0);
});

test('returns unknown cost and error rate for a range without observations', () => {
  const result = buildDashboard([], { service: '', from: '2026-10-17', to: '2026-10-30' });
  assert.deepEqual(result.summary, { requests: 0, errors: 0, errorRate: null, cost: null, missingCosts: 0 });
  assert.deepEqual(result.daily, []);
  assert.equal(isDate('2026-02-30'), false);
  assert.equal(isDate('2024-02-29'), true);
});
